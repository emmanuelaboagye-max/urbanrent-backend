const express = require('express');
const router = express.Router();
const {
  getListings, updateListingStatus, getUsers,
  toggleSuspend, getReports, getStats
} = require('../controllers/adminController');
const { authenticate, requireRole } = require('../middleware/auth');

router.use(authenticate, requireRole('admin'));

router.get('/stats', getStats);
router.get('/listings', getListings);
router.patch('/listings/:id', updateListingStatus);
router.get('/users', getUsers);
router.patch('/users/:id/suspend', toggleSuspend);
router.get('/reports', getReports);

module.exports = router;
