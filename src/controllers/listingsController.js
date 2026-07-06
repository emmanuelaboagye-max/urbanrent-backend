const pool = require('../config/db');

// Unlock fee per room type (GHS)
const UNLOCK_FEES = {
  single_room: 20,
  chamber_hall: 20,
  chamber_hall_sc: 25,
  hostel: 20,
  one_bedroom_sc: 30,
  two_bedroom: 30,
  three_bedroom: 40,
  apartment: 50,
  store: 30,
  office: 40,
};

// GET /api/listings — search with filters
const getListings = async (req, res) => {
  try {
    const {
      region, area, room_type, min_price, max_price,
      has_water, has_electricity, has_parking, is_furnished,
      pets_allowed, page = 1, limit = 20
    } = req.query;

    const conditions = ["l.status = 'approved'", "l.expires_at > NOW()"];
    const params = [];
    let i = 1;

    if (region) { conditions.push(`l.region ILIKE $${i++}`); params.push(`%${region}%`); }
    if (area) { conditions.push(`l.area ILIKE $${i++}`); params.push(`%${area}%`); }
    if (room_type) { conditions.push(`l.room_type = $${i++}`); params.push(room_type); }
    if (min_price) { conditions.push(`l.monthly_rent >= $${i++}`); params.push(min_price); }
    if (max_price) { conditions.push(`l.monthly_rent <= $${i++}`); params.push(max_price); }
    if (has_water === 'true') { conditions.push(`l.has_water = true`); }
    if (has_electricity === 'true') { conditions.push(`l.has_electricity = true`); }
    if (has_parking === 'true') { conditions.push(`l.has_parking = true`); }
    if (is_furnished === 'true') { conditions.push(`l.is_furnished = true`); }
    if (pets_allowed === 'true') { conditions.push(`l.pets_allowed = true`); }

    const offset = (parseInt(page) - 1) * parseInt(limit);
    params.push(parseInt(limit), offset);

    const query = `
      SELECT
        l.id, l.title, l.room_type, l.monthly_rent, l.advance_months,
        l.region, l.area, l.full_address, l.latitude, l.longitude,
        l.has_water, l.has_electricity, l.has_parking, l.is_furnished,
        l.has_ac, l.pets_allowed, l.bathrooms, l.unlock_fee,
        l.is_featured, l.views, l.unlocks, l.created_at,
        u.name as landlord_name,
        u.is_verified_badge as landlord_verified,
        (SELECT url FROM listing_photos WHERE listing_id = l.id AND is_cover = true LIMIT 1) as cover_photo,
        (SELECT COUNT(*) FROM listing_photos WHERE listing_id = l.id) as photo_count
      FROM listings l
      JOIN users u ON l.landlord_id = u.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY l.is_featured DESC, l.created_at DESC
      LIMIT $${i++} OFFSET $${i++}
    `;

    const countQuery = `
      SELECT COUNT(*) FROM listings l
      WHERE ${conditions.join(' AND ')}
    `;

    const [rows, countResult] = await Promise.all([
      pool.query(query, params),
      pool.query(countQuery, params.slice(0, -2))
    ]);

    res.json({
      listings: rows.rows,
      total: parseInt(countResult.rows[0].count),
      page: parseInt(page),
      pages: Math.ceil(parseInt(countResult.rows[0].count) / parseInt(limit))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch listings' });
  }
};

// GET /api/listings/:id — single listing
const getListing = async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      SELECT
        l.*,
        u.name as landlord_name,
        u.phone as landlord_phone,
        u.is_verified_badge as landlord_verified,
        u.profile_photo_url as landlord_photo
      FROM listings l
      JOIN users u ON l.landlord_id = u.id
      WHERE l.id = $1 AND l.status = 'approved'
    `, [id]);

    if (!result.rows[0]) return res.status(404).json({ error: 'Listing not found' });

    const photos = await pool.query(
      'SELECT id, url, is_cover, sort_order FROM listing_photos WHERE listing_id = $1 ORDER BY is_cover DESC, sort_order ASC',
      [id]
    );

    // Increment view count
    await pool.query('UPDATE listings SET views = views + 1 WHERE id = $1', [id]);

    const listing = result.rows[0];

    // Hide landlord phone unless unlocked
    let isUnlocked = false;
    if (req.user) {
      const unlock = await pool.query(
        "SELECT id FROM contact_unlocks WHERE tenant_id = $1 AND listing_id = $2 AND status = 'success'",
        [req.user.id, id]
      );
      isUnlocked = unlock.rows.length > 0;
    }

    if (!isUnlocked) {
      delete listing.landlord_phone;
    }

    res.json({ ...listing, photos: photos.rows, isUnlocked });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch listing' });
  }
};

// POST /api/listings — create listing (landlord only)
const createListing = async (req, res) => {
  try {
    const {
      title, description, room_type, monthly_rent, advance_months,
      region, area, full_address, latitude, longitude,
      has_water, has_electricity, is_tiled, has_wardrobe,
      has_pop_ceiling, has_parking, has_ac, is_furnished,
      pets_allowed, bathrooms
    } = req.body;

    if (!title || !room_type || !monthly_rent) {
      return res.status(400).json({ error: 'Title, room type and rent are required' });
    }

    const unlock_fee = UNLOCK_FEES[room_type] || 30;

    const result = await pool.query(`
      INSERT INTO listings (
        landlord_id, title, description, room_type, monthly_rent, advance_months,
        region, area, full_address, latitude, longitude,
        has_water, has_electricity, is_tiled, has_wardrobe,
        has_pop_ceiling, has_parking, has_ac, is_furnished,
        pets_allowed, bathrooms, unlock_fee
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
      RETURNING *
    `, [
      req.user.id, title, description, room_type, monthly_rent, advance_months || 6,
      region, area, full_address, latitude, longitude,
      has_water || false, has_electricity || false, is_tiled || false, has_wardrobe || false,
      has_pop_ceiling || false, has_parking || false, has_ac || false, is_furnished || false,
      pets_allowed || false, bathrooms || 1, unlock_fee
    ]);

    res.status(201).json({
      listing: result.rows[0],
      message: 'Listing submitted for review. It will go live after admin approval.'
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create listing' });
  }
};

// PATCH /api/listings/:id — update listing
const updateListing = async (req, res) => {
  try {
    const { id } = req.params;
    const listing = await pool.query('SELECT * FROM listings WHERE id = $1', [id]);

    if (!listing.rows[0]) return res.status(404).json({ error: 'Listing not found' });
    if (listing.rows[0].landlord_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not your listing' });
    }

    const fields = ['title','description','monthly_rent','advance_months','region','area',
      'full_address','latitude','longitude','has_water','has_electricity','is_tiled',
      'has_wardrobe','has_pop_ceiling','has_parking','has_ac','is_furnished','pets_allowed','bathrooms'];

    const updates = [];
    const values = [];
    let i = 1;

    fields.forEach(field => {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = $${i++}`);
        values.push(req.body[field]);
      }
    });

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

    updates.push(`updated_at = NOW()`);
    values.push(id);

    const result = await pool.query(
      `UPDATE listings SET ${updates.join(', ')} WHERE id = $${i} RETURNING *`,
      values
    );

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update listing' });
  }
};

// DELETE /api/listings/:id
const deleteListing = async (req, res) => {
  try {
    const { id } = req.params;
    const listing = await pool.query('SELECT landlord_id FROM listings WHERE id = $1', [id]);

    if (!listing.rows[0]) return res.status(404).json({ error: 'Listing not found' });
    if (listing.rows[0].landlord_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not your listing' });
    }

    await pool.query('DELETE FROM listings WHERE id = $1', [id]);
    res.json({ message: 'Listing deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete listing' });
  }
};

// GET /api/listings/my — landlord's own listings
const getMyListings = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT l.*,
        (SELECT url FROM listing_photos WHERE listing_id = l.id AND is_cover = true LIMIT 1) as cover_photo,
        (SELECT COUNT(*) FROM listing_photos WHERE listing_id = l.id) as photo_count
      FROM listings l
      WHERE l.landlord_id = $1
      ORDER BY l.created_at DESC
    `, [req.user.id]);

    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch your listings' });
  }
};

// POST /api/listings/:id/save — save/unsave listing
const toggleSave = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await pool.query(
      'SELECT id FROM saved_listings WHERE tenant_id = $1 AND listing_id = $2',
      [req.user.id, id]
    );

    if (existing.rows.length > 0) {
      await pool.query('DELETE FROM saved_listings WHERE tenant_id = $1 AND listing_id = $2', [req.user.id, id]);
      res.json({ saved: false });
    } else {
      await pool.query('INSERT INTO saved_listings (tenant_id, listing_id) VALUES ($1, $2)', [req.user.id, id]);
      res.json({ saved: true });
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to save listing' });
  }
};

// GET /api/listings/saved — tenant's saved listings
const getSavedListings = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT l.id, l.title, l.room_type, l.monthly_rent, l.region, l.area, l.unlock_fee,
        (SELECT url FROM listing_photos WHERE listing_id = l.id AND is_cover = true LIMIT 1) as cover_photo
      FROM saved_listings s
      JOIN listings l ON s.listing_id = l.id
      WHERE s.tenant_id = $1
      ORDER BY s.created_at DESC
    `, [req.user.id]);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch saved listings' });
  }
};

// POST /api/listings/:id/report
const reportListing = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    if (!reason) return res.status(400).json({ error: 'Reason is required' });

    await pool.query(
      'INSERT INTO reports (reporter_id, listing_id, reason) VALUES ($1, $2, $3)',
      [req.user.id, id, reason]
    );
    res.json({ message: 'Report submitted. Thank you for keeping UrbanRent safe.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to submit report' });
  }
};

module.exports = {
  getListings, getListing, createListing, updateListing,
  deleteListing, getMyListings, toggleSave, getSavedListings, reportListing
};
