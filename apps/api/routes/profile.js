const express = require('express');
const router = express.Router();
const profileController = require('../controllers/profileController');
const authMiddleware = require('../middleware/authMiddleware');

router.get('/', authMiddleware, profileController.getProfile);
router.get('/upload-url', authMiddleware, profileController.getUploadUrl);
router.put('/', authMiddleware, profileController.updateProfile);
router.put('/settings', authMiddleware, profileController.updateSettings);
router.get('/search', authMiddleware, profileController.searchUsers);

module.exports = router;
