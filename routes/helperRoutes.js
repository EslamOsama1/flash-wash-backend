const express = require('express');

const {
    getAllHelpers,
    getActiveHelpers,
    createHelper,
    updateHelper,
    toggleHelperStatus,
    deleteHelper,
} = require('../controllers/helperController');

const { protect } = require('../middleware/protect');
const { restrictTo } = require('../middleware/restrictTo');

const router = express.Router();

// Public endpoint: Customer Form
router.get('/active', getActiveHelpers);

// All remaining endpoints require Admin authentication
router.use(protect);
router.use(restrictTo('admin'));

// Get all helpers with points
router.get('/', getAllHelpers);

// Add helper
router.post('/', createHelper);

// Update helper name
router.patch('/:id', updateHelper);

// Activate / Deactivate helper
router.patch('/:id/toggle-status', toggleHelperStatus);

// Delete helper
router.delete('/:id', deleteHelper);

module.exports = router;