require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const schema = `
-- Users table (both tenants and landlords)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) UNIQUE,
  phone VARCHAR(20) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('tenant', 'landlord', 'admin')),
  is_verified BOOLEAN DEFAULT FALSE,
  is_verified_badge BOOLEAN DEFAULT FALSE,
  ghana_card_url VARCHAR(500),
  profile_photo_url VARCHAR(500),
  is_suspended BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Property listings
CREATE TABLE IF NOT EXISTS listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  landlord_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(500) NOT NULL,
  description TEXT,
  room_type VARCHAR(100) NOT NULL,
  -- room types: single_room, chamber_hall, chamber_hall_sc, one_bedroom_sc,
  --             two_bedroom, three_bedroom, apartment, store, office, hostel
  monthly_rent DECIMAL(10,2) NOT NULL,
  advance_months INTEGER DEFAULT 6,
  region VARCHAR(100),
  area VARCHAR(200),
  full_address TEXT,
  latitude DECIMAL(10,8),
  longitude DECIMAL(11,8),
  -- Amenities (boolean flags)
  has_water BOOLEAN DEFAULT FALSE,
  has_electricity BOOLEAN DEFAULT FALSE,
  is_tiled BOOLEAN DEFAULT FALSE,
  has_wardrobe BOOLEAN DEFAULT FALSE,
  has_pop_ceiling BOOLEAN DEFAULT FALSE,
  has_parking BOOLEAN DEFAULT FALSE,
  has_ac BOOLEAN DEFAULT FALSE,
  is_furnished BOOLEAN DEFAULT FALSE,
  pets_allowed BOOLEAN DEFAULT FALSE,
  bathrooms INTEGER DEFAULT 1,
  -- Listing status
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'rented', 'expired')),
  is_featured BOOLEAN DEFAULT FALSE,
  featured_until TIMESTAMP,
  unlock_fee DECIMAL(10,2) NOT NULL DEFAULT 30.00,
  expires_at TIMESTAMP DEFAULT (NOW() + INTERVAL '90 days'),
  views INTEGER DEFAULT 0,
  unlocks INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Listing photos
CREATE TABLE IF NOT EXISTS listing_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  url VARCHAR(500) NOT NULL,
  is_cover BOOLEAN DEFAULT FALSE,
  sort_order INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Contact unlocks (tenant pays to see landlord contact)
CREATE TABLE IF NOT EXISTS contact_unlocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES users(id),
  listing_id UUID NOT NULL REFERENCES listings(id),
  payment_reference VARCHAR(255) UNIQUE NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')),
  payment_method VARCHAR(50),
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(tenant_id, listing_id)
);

-- Saved/favourited listings
CREATE TABLE IF NOT EXISTS saved_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES users(id),
  listing_id UUID NOT NULL REFERENCES listings(id),
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(tenant_id, listing_id)
);

-- Ratings and reviews
CREATE TABLE IF NOT EXISTS reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES users(id),
  landlord_id UUID NOT NULL REFERENCES users(id),
  listing_id UUID REFERENCES listings(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Reports (fake/misleading listings)
CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES users(id),
  listing_id UUID NOT NULL REFERENCES listings(id),
  reason TEXT NOT NULL,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'dismissed')),
  created_at TIMESTAMP DEFAULT NOW()
);

-- OTP verification
CREATE TABLE IF NOT EXISTS otp_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) NOT NULL,
  code VARCHAR(6) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  used BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  title VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  type VARCHAR(50),
  data JSONB,
  read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status);
CREATE INDEX IF NOT EXISTS idx_listings_room_type ON listings(room_type);
CREATE INDEX IF NOT EXISTS idx_listings_region ON listings(region);
CREATE INDEX IF NOT EXISTS idx_listings_rent ON listings(monthly_rent);
CREATE INDEX IF NOT EXISTS idx_listings_landlord ON listings(landlord_id);
CREATE INDEX IF NOT EXISTS idx_unlocks_tenant ON contact_unlocks(tenant_id);
CREATE INDEX IF NOT EXISTS idx_unlocks_listing ON contact_unlocks(listing_id);
`;

async function migrate() {
  try {
    console.log('Running UrbanRent database migrations...');
    await pool.query(schema);
    console.log('✅ All tables created successfully');

    // Create default admin user
    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash('admin123', 12);
    await pool.query(`
      INSERT INTO users (name, phone, email, password_hash, role, is_verified)
      VALUES ('Admin', '0200000000', 'admin@urbanrent.com', $1, 'admin', true)
      ON CONFLICT (phone) DO NOTHING
    `, [hash]);
    console.log('✅ Default admin created (phone: 0200000000, password: admin123)');
    console.log('⚠️  Change the admin password immediately after first login!');

    process.exit(0);
  } catch (err) {
    console.error('❌ Migration failed:', err.message);
    process.exit(1);
  }
}

migrate();
