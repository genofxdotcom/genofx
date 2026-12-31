/**
 * DataFlow Webhook Controller
 */

const webhookService = require('../services/webhookService');
const DataFlowService = require('../services/DataFlowService');

const ALLOWED_EVENTS = [
  'card.created',
  'card.updated',
  'card.moved',
  'card.deleted',
  'comment.created',
  'attachment.created',
  '*'
];

exports.getBoardWebhooks = async (req, res, next) => {
  try {
    const { id: boardId } = req.params;
    const userId = req.user.id;

    const board = await DataFlowService.getBoardById(boardId, userId);
    if (!board) {
      return res.status(404).json({ success: false, message: 'Board not found' });
    }

    const allWebhooks = await webhookService.getAll();
    const webhooks = allWebhooks.filter(w => w.plugin === 'dataflow' && w.board_id === boardId);

    res.json({ success: true, data: webhooks });
  } catch (error) {
    next(error);
  }
};

exports.createBoardWebhook = async (req, res, next) => {
  try {
    const { id: boardId } = req.params;
    const userId = req.user.id;
    const { url, event = '*', active = true } = req.body;

    if (!ALLOWED_EVENTS.includes(event)) {
      return res.status(400).json({ success: false, message: 'Invalid event type' });
    }

    const board = await DataFlowService.getBoardById(boardId, userId);
    if (!board) {
      return res.status(404).json({ success: false, message: 'Board not found' });
    }

    const webhook = await webhookService.add({
      url,
      event,
      table: 'dataflow',
      active,
      plugin: 'dataflow',
      board_id: boardId
    });

    res.status(201).json({ success: true, data: webhook });
  } catch (error) {
    next(error);
  }
};

exports.updateWebhook = async (req, res, next) => {
  try {
    const { webhookId } = req.params;
    const { url, event, active } = req.body;

    if (event && !ALLOWED_EVENTS.includes(event)) {
      return res.status(400).json({ success: false, message: 'Invalid event type' });
    }

    const updated = await webhookService.update(webhookId, {
      ...(url ? { url } : {}),
      ...(event ? { event } : {}),
      ...(typeof active === 'boolean' ? { active } : {})
    });

    if (!updated) {
      return res.status(404).json({ success: false, message: 'Webhook not found' });
    }

    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
};

exports.deleteWebhook = async (req, res, next) => {
  try {
    const { webhookId } = req.params;
    await webhookService.remove(webhookId);
    res.json({ success: true, message: 'Webhook deleted' });
  } catch (error) {
    next(error);
  }
};
