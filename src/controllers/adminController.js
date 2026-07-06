const pool = require('../config/db');

// GET /api/admin/listings — pending listings
const getListings = async (req, res) => {
  const { status = 'pending', page = 1, limit = 20 } = req.query;
  const offset = (page - 1) * limit;

  try {
    const result = await pool.query(`
      SELECT l.*, u.name as landlord_name, u.phone as landlord_phone,
        (SELECT url FROM listing_photos WHERE listing_id = l.id AND is_cover = true LIMIT 1) as cover_photo
      FROM listings l
      JOIN users u ON l.landlord_id = u.id
      WHERE l.status = $1
      ORDER BY l.created_at ASC
      LIMIT $2 OFFSET $3
    `, [status, limit, offset]);

    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch listings' });
  }
};

// PATCH /api/admin/listings/:id — approve or reject
const updateListingStatus = async (req, res) => {
  const { id } = req.params;
  const { status, rejection_reason } = req.body;

  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status must be approved or rejected' });
  }

  try {
    await pool.query(
      'UPDATE listings SET status = $1, updated_at = NOW() WHERE id = $2',
      [status, id]
    );

    // TODO: Send push notification to landlord
    res.json({ message: `Listing ${status}` });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update listing' });
  }
};

// GET /api/admin/users
const getUsers = async (req, res) => {
  const { role, page = 1, limit = 50 } = req.query;
  const offset = (page - 1) * limit;

  try {
    const conditions = role ? [`role = '${role}'`] : [];
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(`
      SELECT id, name, phone, email, role, is_verified, is_verified_badge,
             is_suspended, created_at
      FROM users ${where}
      ORDER BY created_at DESC
      LIMIT $1 OFFSET $2
    `, [limit, offset]);

    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch users' });
  }
};

// PATCH /api/admin/users/:id/suspend
const toggleSuspend = async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      'UPDATE users SET is_suspended = NOT is_suspended WHERE id = $1 RETURNING is_suspended',
      [id]
    );
    res.json({ suspended: result.rows[0].is_suspended });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update user' });
  }
};

// GET /api/admin/reports
const getReports = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT r.*, u.name as reporter_name, l.title as listing_title
      FROM reports r
      JOIN users u ON r.reporter_id = u.id
      JOIN listings l ON r.listing_id = l.id
      WHERE r.status = 'pending'
      ORDER BY r.created_at ASC
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch reports' });
  }
};

// GET /api/admin/stats
const getStats = async (req, res) => {
  try {
    const [users, listings, unlocks, revenue] = await Promise.all([
      pool.query("SELECT COUNT(*) FROM users WHERE role != 'admin'"),
      pool.query("SELECT status, COUNT(*) FROM listings GROUP BY status"),
      pool.query("SELECT COUNT(*) FROM contact_unlocks WHERE status = 'success'"),
      pool.query("SELECT SUM(amount) FROM contact_unlocks WHERE status = 'success'")
    ]);

    res.json({
      total_users: parseInt(users.rows[0].count),
      listings_by_status: listings.rows,
      total_unlocks: parseInt(unlocks.rows[0].count),
      total_revenue: parseFloat(revenue.rows[0].sum || 0)
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
};

module.exports = { getListings, updateListingStatus, getUsers, toggleSuspend, getReports, getStats };
