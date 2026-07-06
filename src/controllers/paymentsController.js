const axios = require('axios');
const crypto = require('crypto');
const pool = require('../config/db');

const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;

// POST /api/listings/:id/unlock — initiate payment
const initiateUnlock = async (req, res) => {
  try {
    const { id } = req.params;

    // Get listing
    const listingResult = await pool.query(
      "SELECT id, title, unlock_fee, status FROM listings WHERE id = $1",
      [id]
    );
    const listing = listingResult.rows[0];
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    if (listing.status !== 'approved') return res.status(400).json({ error: 'Listing not available' });

    // Check already unlocked
    const existing = await pool.query(
      "SELECT id FROM contact_unlocks WHERE tenant_id = $1 AND listing_id = $2 AND status = 'success'",
      [req.user.id, id]
    );
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'You have already unlocked this contact' });
    }

    // Get tenant info
    const tenantResult = await pool.query('SELECT email, phone FROM users WHERE id = $1', [req.user.id]);
    const tenant = tenantResult.rows[0];

    const reference = `ur_${Date.now()}_${req.user.id.slice(0, 8)}`;
    const amountKobo = Math.round(listing.unlock_fee * 100); // Paystack uses kobo (pesewas for GHS)

    // Initialize Paystack transaction
    const paystackRes = await axios.post(
      'https://api.paystack.co/transaction/initialize',
      {
        email: tenant.email || `${tenant.phone}@urbanrent.com`,
        amount: amountKobo,
        currency: 'GHS',
        reference,
        callback_url: `${process.env.APP_URL || 'https://urbanrent.com'}/payment/callback`,
        metadata: {
          listing_id: id,
          tenant_id: req.user.id,
          listing_title: listing.title
        },
        channels: ['mobile_money', 'card']
      },
      { headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` } }
    );

    // Save pending unlock record
    await pool.query(
      `INSERT INTO contact_unlocks (tenant_id, listing_id, payment_reference, amount, status)
       VALUES ($1, $2, $3, $4, 'pending')
       ON CONFLICT (tenant_id, listing_id) DO UPDATE SET
         payment_reference = $3, status = 'pending', created_at = NOW()`,
      [req.user.id, id, reference, listing.unlock_fee]
    );

    res.json({
      authorization_url: paystackRes.data.data.authorization_url,
      reference,
      amount: listing.unlock_fee
    });
  } catch (err) {
    console.error('Paystack error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Payment initiation failed' });
  }
};

// POST /api/payments/verify — verify after redirect
const verifyPayment = async (req, res) => {
  try {
    const { reference } = req.body;
    if (!reference) return res.status(400).json({ error: 'Reference required' });

    const paystackRes = await axios.get(
      `https://api.paystack.co/transaction/verify/${reference}`,
      { headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` } }
    );

    const data = paystackRes.data.data;

    if (data.status === 'success') {
      await pool.query(
        `UPDATE contact_unlocks SET status = 'success', payment_method = $1
         WHERE payment_reference = $2`,
        [data.channel, reference]
      );

      // Get the listing contact info
      const unlockResult = await pool.query(
        `SELECT u.phone, u.name, l.full_address, l.latitude, l.longitude
         FROM contact_unlocks cu
         JOIN listings l ON cu.listing_id = l.id
         JOIN users u ON l.landlord_id = u.id
         WHERE cu.payment_reference = $1`,
        [reference]
      );

      if (unlockResult.rows[0]) {
        // Increment unlock counter
        await pool.query(
          `UPDATE listings SET unlocks = unlocks + 1
           WHERE id = (SELECT listing_id FROM contact_unlocks WHERE payment_reference = $1)`,
          [reference]
        );

        return res.json({
          success: true,
          contact: unlockResult.rows[0]
        });
      }
    }

    res.json({ success: false, status: data.status });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Payment verification failed' });
  }
};

// POST /api/payments/webhook — Paystack webhook
const handleWebhook = async (req, res) => {
  try {
    const hash = crypto
      .createHmac('sha512', PAYSTACK_SECRET)
      .update(req.body)
      .digest('hex');

    if (hash !== req.headers['x-paystack-signature']) {
      return res.status(400).send('Invalid signature');
    }

    const event = JSON.parse(req.body);

    if (event.event === 'charge.success') {
      const { reference } = event.data;
      await pool.query(
        `UPDATE contact_unlocks SET status = 'success' WHERE payment_reference = $1 AND status = 'pending'`,
        [reference]
      );

      // Update unlock count
      await pool.query(
        `UPDATE listings SET unlocks = unlocks + 1
         WHERE id = (SELECT listing_id FROM contact_unlocks WHERE payment_reference = $1)`,
        [reference]
      );
    }

    res.sendStatus(200);
  } catch (err) {
    console.error('Webhook error:', err);
    res.sendStatus(500);
  }
};

module.exports = { initiateUnlock, verifyPayment, handleWebhook };
