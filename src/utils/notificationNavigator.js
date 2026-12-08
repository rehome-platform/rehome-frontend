/**
 * Resolves the destination URL for a given notification based on targetType, targetId, and userRole.
 *
 * @param {Object} [notification] - Notification object
 * @param {string} [notification.targetType] - Target entity type (e.g. CONSIGNMENT, ORDER, RETURN, INVENTORY, etc.)
 * @param {string|number} [notification.targetId] - Target entity identifier (formId, sku, orderId, etc.)
 * @param {string} [userRole='moderator'] - Role of current user ('moderator', 'staff', 'admin')
 * @returns {string} Application route path
 */
export function resolveNotificationUrl(notification, userRole) {
  let role = 'moderator';
  if (typeof userRole === 'string' && userRole.trim()) {
    role = userRole.trim().toLowerCase();
  } else if (notification && typeof notification === 'object' && notification.role) {
    role = String(notification.role).trim().toLowerCase();
  }

  const defaultRoute = role === 'admin' ? '/admin' : '/moderator';

  if (!notification || typeof notification !== 'object') {
    return defaultRoute;
  }

  const rawType = notification.targetType;
  if (!rawType || typeof rawType !== 'string') {
    return defaultRoute;
  }

  const type = rawType.trim().toUpperCase();
  const id = notification.targetId != null ? String(notification.targetId).trim() : '';

  if (role === 'admin') {
    switch (type) {
      case 'ACCOUNT':
      case 'MEMBER':
      case 'ORGANIZATION':
      case 'USER':
        return '/admin/users';

      case 'MODERATOR':
      case 'STAFF':
        return '/admin/moderators';

      case 'WAREHOUSE':
        return '/admin/warehouses';

      case 'VIOLATION':
      case 'REPORT':
      case 'VIOLATION_REPORT':
        return '/admin/users';

      case 'AUDIT':
      case 'AUDIT_LOG':
        return '/admin/audit-logs';

      case 'CONFIG':
      case 'SYSTEM_CONFIG':
        return '/admin/configs';

      default:
        return '/admin';
    }
  }

  // Moderator / Staff / Default fallback
  switch (type) {
    case 'CONSIGNMENT':
    case 'CONSIGNMENT_FORM':
      return id ? `/moderator/consignments/${id}` : '/moderator/consignments';

    case 'PACKING':
    case 'ORDER':
      return id ? `/moderator/packing?orderId=${encodeURIComponent(id)}` : '/moderator/packing';

    case 'WITHDRAWAL':
    case 'ITEM_WITHDRAWAL':
    case 'WITHDRAWAL_REQUEST':
      return id ? `/moderator/counter?refId=${encodeURIComponent(id)}` : '/moderator/queue?type=WITHDRAWAL';

    case 'DEGRADED_ITEM':
    case 'DEGRADED_ITEM_CASE':
      return id ? `/moderator/inventory?status=DEGRADED&caseId=${encodeURIComponent(id)}` : '/moderator/inventory?status=DEGRADED';

    case 'END_OF_TERM':
    case 'TERM_EXPIRY':
      return id ? `/moderator/inventory/${encodeURIComponent(id)}/re-consign` : '/moderator/end-of-term';

    case 'RETURN':
    case 'RETURN_REQUEST':
      return id ? `/moderator/returns?id=${encodeURIComponent(id)}` : '/moderator/returns';

    case 'ORGANIZATION':
    case 'VERIFICATION':
      return id ? `/moderator/verifications?id=${encodeURIComponent(id)}` : '/moderator/verifications';

    case 'LEGAL_CHANGE':
      return id
        ? `/moderator/verifications?tab=LEGAL_CHANGES&id=${encodeURIComponent(id)}`
        : '/moderator/verifications?tab=LEGAL_CHANGES';

    case 'DONATION_REASSIGN':
    case 'DONATION_ON_HOLD':
      return id
        ? `/moderator/donations?tab=ON_HOLD&donationId=${encodeURIComponent(id)}`
        : '/moderator/donations?tab=ON_HOLD';

    case 'DONATION':
    case 'DONATION_RECORDED':
    case 'DONATION_HANDOVER':
    case 'DONATION_PICKUP':
    case 'DONATION_PREP':
    case 'DONATION_REASSIGNED':
      return id
        ? `/moderator/donations?donationId=${encodeURIComponent(id)}`
        : '/moderator/donations';

    case 'CAMPAIGN':
      return id
        ? `/moderator/donations?campaignId=${encodeURIComponent(id)}`
        : '/moderator/donations';

    case 'VIOLATION':
    case 'REPORT':
      return id ? `/moderator/reports?id=${encodeURIComponent(id)}` : '/moderator/reports';

    case 'VIOLATION_REPORT':
    case 'VIOLATION_REPORT_HANDLED':
      return id ? `/moderator/reports?id=${encodeURIComponent(id)}` : '/moderator/reports';

    case 'INVENTORY':
    case 'PRODUCT':
      return id ? `/moderator/inventory/${id}` : '/moderator/inventory';

    case 'INBOX':
    case 'CONVERSATION':
      return '/moderator/inbox';

    default:
      return '/moderator';
  }
}
