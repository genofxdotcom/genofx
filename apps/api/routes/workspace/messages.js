/**
 * Workspace Messages Routes
 * 
 * All routes here are automatically protected by the workspace router.
 * req.workspace and req.workspaceRole are available.
 */

const express = require('express');
const router = express.Router({ mergeParams: true });
const messageController = require('../../controllers/messageController');

// Helper to get workspace ID from params
const getWorkspaceId = (req) => req.params.workspaceId;

// Inject workspace ID into controller calls
// The message controller expects workspace_id in headers or body

// Conversations
router.get('/conversations', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.getConversations(req, res, next);
});

router.get('/conversations/:id', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.getConversation(req, res, next);
});

router.post('/conversations/dm', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.createDM(req, res, next);
});

router.post('/conversations/channel', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.createChannel(req, res, next);
});

router.delete('/conversations/:id', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.deleteConversation(req, res, next);
});

router.delete('/conversations/:id/messages', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.clearConversation(req, res, next);
});

// Messages
router.get('/conversations/:id/messages', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.getMessages(req, res, next);
});

router.post('/conversations/:id/messages', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.sendMessage(req, res, next);
});

router.put('/:id', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.editMessage(req, res, next);
});

router.delete('/:id', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.deleteMessage(req, res, next);
});

// Reactions
router.post('/:id/reactions', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.addReaction(req, res, next);
});

router.delete('/:id/reactions/:emoji', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.removeReaction(req, res, next);
});

// Read receipts
router.post('/conversations/:id/read', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.markAsRead(req, res, next);
});

// Search
router.get('/search', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.searchMessages(req, res, next);
});

// Available users for DM
router.get('/users', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.getAvailableUsers(req, res, next);
});

// Search users
router.get('/users/search', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.searchUsersByUsername(req, res, next);
});

// Channel member management
router.post('/conversations/:id/members', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.addMember(req, res, next);
});

router.delete('/conversations/:id/members/:userId', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.removeMember(req, res, next);
});

// Leave conversation
router.post('/conversations/:id/leave', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.leaveConversation(req, res, next);
});

// Mute/unmute
router.post('/conversations/:id/mute', (req, res, next) => {
    req.headers['x-workspace-id'] = getWorkspaceId(req);
    messageController.toggleMute(req, res, next);
});

module.exports = router;
