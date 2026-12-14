import React from 'react';
import type { UserRole } from '../../context/AuthContext';
import { isClientViewerLikeRole } from '../../utils/roleLabels';
import type { ProjectSummary } from '../../App';

export interface PaymentProgressInfo {
  totalAgreedFee: number;
  totalPaid: number;
  remainingAmount?: number;
  percentage: number;
}

export function derivePaymentProgressFromProject(
  project: ProjectSummary | undefined,
  userRole: UserRole,
): PaymentProgressInfo | null {
  if (!project) return null;
  const canSeePricing =
    userRole === 'ADMIN' ||
    (userRole === 'CLIENT_LEADER' && Boolean(project.showPricingClientLeader)) ||
    (isClientViewerLikeRole(userRole) && Boolean(project.showPricingClientViewer));
  if (!canSeePricing) return null;

  const totalAgreedFee = Number(project.totalAgreedFee || 0);
  if (totalAgreedFee <= 0) return null;

  const totalPaid = Math.max(0, Number(project.advancePaymentReceived || 0));
  return {
    totalAgreedFee,
    totalPaid,
    remainingAmount: Math.max(0, totalAgreedFee - totalPaid),
    percentage: Math.min(100, Math.round((totalPaid / totalAgreedFee) * 100)),
  };
}

function formatInrCompact(amount: number): string {
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2).replace(/\.00$/, '')}Cr`;
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(2).replace(/\.00$/, '')}L`;
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

interface PaymentProgressComparisonProps {
  projectPercentage: number;
  paymentProgress?: PaymentProgressInfo | null;
  compact?: boolean;
}

export const PaymentProgressComparison: React.FC<PaymentProgressComparisonProps> = ({
  projectPercentage,
  paymentProgress,
  compact = false,
}) => {
  if (!paymentProgress || paymentProgress.totalAgreedFee <= 0) return null;

  const payPct = Math.max(0, Math.min(100, Math.round(paymentProgress.percentage)));
  const projPct = Math.max(0, Math.min(100, Math.round(projectPercentage)));
  const diff = projPct - payPct;

  let barColor = '#BF935A';
  let pillBg = '#F9F4EF';
  let pillColor = '#695132';
  let statusText = 'Aligned';

  if (diff >= 10) {
    barColor = '#D97706';
    pillBg = '#FFFAEB';
    pillColor = '#B54708';
    statusText = `Work ahead by ${diff}% • Payment due`;
  } else if (diff <= -10) {
    barColor = '#027A48';
    pillBg = '#ECFDF3';
    pillColor = '#027A48';
    statusText = `Payments ahead by ${Math.abs(diff)}%`;
  }

  return (
    <div
      data-testid="payment-progress-comparison"
      style={{
        marginTop: compact ? '14px' : '16px',
        paddingTop: compact ? '12px' : '14px',
        borderTop: '1px solid #EFECE6',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: '7px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
          <span style={{ fontSize: compact ? '12.5px' : '13px', fontWeight: 700, color: '#1D1D1F' }}>
            Payment Progress
          </span>
          <span style={{ fontSize: '11.5px', color: '#686869', fontWeight: 600 }}>
            ({formatInrCompact(paymentProgress.totalPaid)} / {formatInrCompact(paymentProgress.totalAgreedFee)})
          </span>
        </div>
        <span style={{ fontSize: compact ? '13px' : '14px', fontWeight: 800, color: '#1D1D1F' }}>
          {payPct}%
        </span>
      </div>

      <div
        style={{
          width: '100%',
          height: '8px',
          borderRadius: '999px',
          background: '#F2EDE6',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${payPct}%`,
            height: '100%',
            borderRadius: '999px',
            background: barColor,
            transition: 'width 0.35s ease',
          }}
        />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '11px', color: '#686869' }}>
          Work {projPct}% vs Payment {payPct}%
        </span>
        <span
          style={{
            fontSize: '11px',
            fontWeight: 700,
            background: pillBg,
            color: pillColor,
            padding: '3px 9px',
            borderRadius: '999px',
          }}
        >
          {statusText}
        </span>
      </div>
    </div>
  );
};
