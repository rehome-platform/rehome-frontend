import { describe, expect, it } from 'vitest';
import {
  QUEUE_TYPE_LABELS,
  taskTypeLabel,
  queueItemMeta,
  formatWaitTime,
  sortQueueItemsNewestFirst,
} from '../../../src/features/moderator/models/queueModel.js';

describe('queue waits across whole days', () => {
  it.each([
    [5, '< 10 phút'],
    [35, '30 phút'],
    [120, '2 giờ'],
    [23 * 60, '23 giờ'],
    [24 * 60, '1 ngày'],
    [25 * 60, '1 ngày 1 giờ'],
    [48 * 60, '2 ngày'],
  ])('formats %i minutes as %s', (minutes, expected) => {
    expect(formatWaitTime(minutes)).toBe(expected);
  });
});

describe('Queue Model: taskTypeLabel, Queue Types & sorting', () => {
  it('maps backend QueueType enums to user-friendly Vietnamese labels', () => {
    expect(taskTypeLabel({ type: 'FORM_REVIEW' })).toBe('Duyệt form ký gửi');
    expect(taskTypeLabel({ type: 'INSPECTION' })).toBe('Kiểm định tại quầy');
    expect(taskTypeLabel({ type: 'PACKING' })).toBe('Đóng gói đơn hàng');
    expect(taskTypeLabel({ type: 'RETURN' })).toBe('Yêu cầu trả hàng');
    expect(taskTypeLabel({ type: 'ORG_VERIFICATION' })).toBe('Xác minh tổ chức');
    expect(taskTypeLabel({ type: 'LEGAL_CHANGE' })).toBe('Thay đổi pháp lý');
    expect(taskTypeLabel({ type: 'DONATION_PREP' })).toBe('Chuẩn bị quyên góp');
    expect(taskTypeLabel({ type: 'VIOLATION_REPORT' })).toBe('Báo cáo vi phạm');
  });

  it('correctly maps ORG_VERIFICATION items from backend API response to "Xác minh tổ chức"', () => {
    const apiItem = {
      id: 'e607dfd1-9d01-4655-b8db-22a57cb7a2d1',
      type: 'ORG_VERIFICATION',
      refId: 'b2917287-3274-4460-bc6f-493df3ddf596',
      claimedBy: null,
      claimedAt: null,
      createdAt: '2026-11-01T11:20:34.940463Z',
    };
    const meta = queueItemMeta(apiItem);
    expect(meta.typeLabel).toBe('Xác minh tổ chức');
    expect(meta.type).toBe('ORG_VERIFICATION');
  });

  it('falls back to typeParam when item.type is not present', () => {
    expect(taskTypeLabel({}, 'ORG_VERIFICATION')).toBe('Xác minh tổ chức');
    expect(taskTypeLabel(null, 'PACKING')).toBe('Đóng gói đơn hàng');
  });

  it('falls back to "Công việc điểm ký gửi" for unknown types', () => {
    expect(taskTypeLabel({ type: 'UNKNOWN_TYPE' })).toBe('Công việc điểm ký gửi');
    expect(taskTypeLabel(null, null)).toBe('Công việc điểm ký gửi');
  });

  it('sorts items descending by createdAt or queuedAt and places missing timestamps last', () => {
    const items = [
      { queueId: 'q-old', createdAt: '2026-11-18T08:00:00Z' },
      { queueId: 'q-missing' },
      { queueId: 'q-newest', createdAt: '2026-11-19T12:30:00Z' },
      { queueId: 'q-mid', queuedAt: '2026-11-19T09:00:00Z' },
      { queueId: 'q-invalid', createdAt: 'not-a-date' },
    ];

    const originalOrder = items.map((i) => i.queueId);
    const sorted = sortQueueItemsNewestFirst(items);

    expect(sorted.map((i) => i.queueId)).toEqual([
      'q-newest',
      'q-mid',
      'q-old',
      'q-missing',
      'q-invalid',
    ]);
    expect(items.map((i) => i.queueId)).toEqual(originalOrder);
  });
});

