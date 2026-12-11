export interface PlatformPolicyConfig {
  lateFee: {
    enabled: boolean;
    gracePeriodDays: number;
    flatFeePaisa: number;
    percentBasisPoints: number;
    requiresClientPolicyApproval: boolean;
  };
  proration: {
    enabled: boolean;
    requiresClientPolicyApproval: boolean;
  };
  partialPaymentAllocationOrder: Array<'OPENING_ARREARS' | 'SERVICE_CHARGE' | 'RENT' | 'LATE_FEE' | 'ADJUSTMENT'>;
  missedInstallmentPolicy: {
    resumeRemindersAfterGraceDays: number;
    markPlanMissedAfterDays: number;
  };
  suspensionPolicy: {
    revokeActiveSessionsImmediately: boolean;
    preserveTenancyAndFinancialHistory: boolean;
    pauseAutomatedAutoPayDebits: boolean;
    allowManualBalanceSettlement: boolean;
  };
  payoutRouting: {
    model: 'HOMEOWNER_MERCHANT_SETTLEMENT' | 'PLATFORM_ESCROW_PENDING_APPROVAL';
    settlementTPlusDays: number;
    requiresMerchantKyc: boolean;
  };
  retention: {
    financialLedgerYears: number;
    auditLogsYears: number;
    historicalTenantReadAccess: boolean;
  };
}

export const DEFAULT_PLATFORM_POLICY: PlatformPolicyConfig = {
  lateFee: {
    enabled: false,
    gracePeriodDays: 5,
    flatFeePaisa: 0,
    percentBasisPoints: 0,
    requiresClientPolicyApproval: true,
  },
  proration: {
    enabled: false,
    requiresClientPolicyApproval: true,
  },
  partialPaymentAllocationOrder: ['OPENING_ARREARS', 'SERVICE_CHARGE', 'RENT', 'LATE_FEE', 'ADJUSTMENT'],
  missedInstallmentPolicy: {
    resumeRemindersAfterGraceDays: 1,
    markPlanMissedAfterDays: 3,
  },
  suspensionPolicy: {
    revokeActiveSessionsImmediately: true,
    preserveTenancyAndFinancialHistory: true,
    pauseAutomatedAutoPayDebits: true,
    allowManualBalanceSettlement: true,
  },
  payoutRouting: {
    model: 'HOMEOWNER_MERCHANT_SETTLEMENT',
    settlementTPlusDays: 2,
    requiresMerchantKyc: true,
  },
  retention: {
    financialLedgerYears: 7,
    auditLogsYears: 7,
    historicalTenantReadAccess: true,
  },
};
