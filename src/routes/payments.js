// routes/payments.js
const express = require('express');
const router = express.Router();
const { verifyPayment, handleWebhook } = require('../controllers/paymentsController');
const { authenticate } = require('../middleware/auth');

router.post('/verify', authenticate, verifyPayment);
router.post('/webhook', handleWebhook); // Raw body — configured in index.js

module.exports = router;
