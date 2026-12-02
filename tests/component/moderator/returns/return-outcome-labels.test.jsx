import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { resolveReturnResultMeta } from '../../../../src/features/moderator/models/historyTableModel.js';
import { ReturnQueueRow } from '../../../../src/features/moderator/components/returns/ReturnQueueRow.jsx';
import { ReturnQuickDetailModal } from '../../../../src/features/moderator/components/returns/ReturnSections.jsx';

describe('W30: Explicit return outcomes instead of generic "Đã xong"', () => {
  it('resolveReturnResultMeta distinguishes VALID, INVALID, LOST, REJECTED, and CANCELLED clearly', () => {
    expect(resolveReturnResultMeta({ rawStatus: 'VALID', itemAction: 'RELIST' }).label).toBe('Hợp lệ · Đăng bán lại');
    expect(resolveReturnResultMeta({ rawStatus: 'VALID', itemAction: 'RETURN_TO_SELLER' }).label).toBe('Hợp lệ · Trả người gửi');
    expect(resolveReturnResultMeta({ rawStatus: 'VALID', itemAction: 'DISCARD' }).label).toBe('Hợp lệ · Loại bỏ');
    expect(resolveReturnResultMeta({ rawStatus: 'VALID', degraded: true }).label).toBe('Hợp lệ · Hàng xuống cấp');
    expect(resolveReturnResultMeta({ rawStatus: 'INVALID' }).label).toBe('Không hợp lệ');
    expect(resolveReturnResultMeta({ rawStatus: 'INVALID', shipBackStatus: 'SHIPPING' }).label).toBe('Không hợp lệ · Đang gửi lại GHN');
    expect(resolveReturnResultMeta({ rawStatus: 'LOST' }).label).toBe('Thất lạc · Hoàn tiền');
    expect(resolveReturnResultMeta({ rawStatus: 'REJECTED' }).label).toBe('Đã từ chối');
    expect(resolveReturnResultMeta({ rawStatus: 'CANCELLED', rejectReason: 'Không đủ ảnh' }).label).toBe('Đã từ chối');
    expect(resolveReturnResultMeta({ rawStatus: 'CANCELLED' }).label).toBe('Từ chối / Đã hủy');
  });

  it('ReturnQueueRow renders explicit outcome pills instead of "Đã xong"', () => {
    const rows = [
      { id: 'r1', orderNo: 'OD-101', buyerName: 'Buyer 1', status: 'RESOLVED', rawStatus: 'VALID', itemAction: 'RELIST' },
      { id: 'r2', orderNo: 'OD-102', buyerName: 'Buyer 2', status: 'RESOLVED', rawStatus: 'INVALID' },
      { id: 'r3', orderNo: 'OD-103', buyerName: 'Buyer 3', status: 'RESOLVED', rawStatus: 'LOST' },
      { id: 'r4', orderNo: 'OD-104', buyerName: 'Buyer 4', status: 'RESOLVED', rawStatus: 'CANCELLED' },
    ];

    render(
      <table>
        <tbody>
          {rows.map((r) => (
            <ReturnQueueRow
              key={r.id}
              r={r}
              isOverdueItem={false}
              handleOpenReview={vi.fn()}
              handleOpenInspect={vi.fn()}
            />
          ))}
        </tbody>
      </table>
    );

    expect(screen.getByText('Hợp lệ · Đăng bán lại')).toBeInTheDocument();
    expect(screen.getByText('Không hợp lệ')).toBeInTheDocument();
    expect(screen.getByText('Thất lạc · Hoàn tiền')).toBeInTheDocument();
    expect(screen.getByText('Từ chối / Đã hủy')).toBeInTheDocument();
    expect(screen.queryByText('Đã xong')).not.toBeInTheDocument();
  });

  it('ReturnQuickDetailModal renders explicit outcome label instead of "Đã xong"', () => {
    render(
      <ReturnQuickDetailModal
        item={{
          id: 'r-lost',
          orderNo: 'OD-999',
          buyerName: 'Nguyễn Minh',
          status: 'RESOLVED',
          rawStatus: 'LOST',
          refundAmount: 250000,
        }}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Thất lạc · Hoàn tiền')).toBeInTheDocument();
    expect(screen.queryByText('Đã xong')).not.toBeInTheDocument();
  });
});
