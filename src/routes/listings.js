const express = require('express');
const router = express.Router();
const {
  getListings, getListing, createListing, updateListing,
  deleteListing, getMyListings, toggleSave, getSavedListings, reportListing
} = require('../controllers/listingsController');
const { initiateUnlock } = require('../controllers/paymentsController');
const { authenticate, requireRole } = require('../middleware/auth');

router.get('/', getListings);                                                        // Public search
router.get('/saved', authenticate, requireRole('tenant'), getSavedListings);        // Tenant saved
router.get('/my', authenticate, requireRole('landlord'), getMyListings);            // Landlord's own
router.get('/:id', authenticate, getListing);                                       // Single listing
router.post('/', authenticate, requireRole('landlord'), createListing);             // Create listing
router.patch('/:id', authenticate, updateListing);                                  // Edit listing
router.delete('/:id', authenticate, deleteListing);                                 // Delete listing
router.post('/:id/save', authenticate, requireRole('tenant'), toggleSave);          // Save/unsave
router.post('/:id/unlock', authenticate, requireRole('tenant'), initiateUnlock);    // Pay to unlock
router.post('/:id/report', authenticate, reportListing);                            // Report listing

module.exports = router;
