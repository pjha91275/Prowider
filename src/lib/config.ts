export interface ServiceSeedDef {
  code: string;
  name: string;
  description: string;
  requiredProviders: number;
  mandatoryProviderCodes: string[];
  poolProviderCodes: string[];
}

export interface ProviderSeedDef {
  code: string;
  name: string;
  email: string;
  servicesOffered: string[];
  monthlyQuota: number;
}

export const DEFAULT_MONTHLY_QUOTA = 10;
export const SUBSCRIPTION_PLAN_NAME = 'Monthly Pro (10 Leads Quota)';
export const SUBSCRIPTION_AMOUNT = 999; // INR
export const SUBSCRIPTION_CURRENCY = 'INR';

export const SERVICE_SEED_DATA: ServiceSeedDef[] = [
  {
    code: 'service-1',
    name: 'Service 1',
    description: 'Home Shifting & Packing (Mandatory: Provider 1; Rotating: Providers 2, 3, 4)',
    requiredProviders: 3,
    mandatoryProviderCodes: ['provider-1'],
    poolProviderCodes: ['provider-2', 'provider-3', 'provider-4'],
  },
  {
    code: 'service-2',
    name: 'Service 2',
    description: 'Office & Commercial Relocation (Mandatory: Provider 5; Rotating: Providers 6, 7, 8)',
    requiredProviders: 3,
    mandatoryProviderCodes: ['provider-5'],
    poolProviderCodes: ['provider-6', 'provider-7', 'provider-8'],
  },
  {
    code: 'service-3',
    name: 'Service 3',
    description:
      'Vehicle & Storage Transport (Mandatory: Providers 1, 4; Rotating: Providers 2, 3, 5, 6, 7, 8)',
    requiredProviders: 3,
    mandatoryProviderCodes: ['provider-1', 'provider-4'],
    poolProviderCodes: [
      'provider-2',
      'provider-3',
      'provider-5',
      'provider-6',
      'provider-7',
      'provider-8',
    ],
  },
];

export const PROVIDER_SEED_DATA: ProviderSeedDef[] = [
  {
    code: 'provider-1',
    name: 'Provider 1',
    email: 'provider1@prowider.example',
    servicesOffered: ['service-1', 'service-3'],
    monthlyQuota: DEFAULT_MONTHLY_QUOTA,
  },
  {
    code: 'provider-2',
    name: 'Provider 2',
    email: 'provider2@prowider.example',
    servicesOffered: ['service-1', 'service-3'],
    monthlyQuota: DEFAULT_MONTHLY_QUOTA,
  },
  {
    code: 'provider-3',
    name: 'Provider 3',
    email: 'provider3@prowider.example',
    servicesOffered: ['service-1', 'service-3'],
    monthlyQuota: DEFAULT_MONTHLY_QUOTA,
  },
  {
    code: 'provider-4',
    name: 'Provider 4',
    email: 'provider4@prowider.example',
    servicesOffered: ['service-1', 'service-3'],
    monthlyQuota: DEFAULT_MONTHLY_QUOTA,
  },
  {
    code: 'provider-5',
    name: 'Provider 5',
    email: 'provider5@prowider.example',
    servicesOffered: ['service-2', 'service-3'],
    monthlyQuota: DEFAULT_MONTHLY_QUOTA,
  },
  {
    code: 'provider-6',
    name: 'Provider 6',
    email: 'provider6@prowider.example',
    servicesOffered: ['service-2', 'service-3'],
    monthlyQuota: DEFAULT_MONTHLY_QUOTA,
  },
  {
    code: 'provider-7',
    name: 'Provider 7',
    email: 'provider7@prowider.example',
    servicesOffered: ['service-2', 'service-3'],
    monthlyQuota: DEFAULT_MONTHLY_QUOTA,
  },
  {
    code: 'provider-8',
    name: 'Provider 8',
    email: 'provider8@prowider.example',
    servicesOffered: ['service-2', 'service-3'],
    monthlyQuota: DEFAULT_MONTHLY_QUOTA,
  },
];

export function getCurrentPeriod(date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function shouldUseTransactions(): boolean {
  const envVal = process.env.MONGODB_USE_TRANSACTIONS;
  if (envVal === undefined || envVal === '') {
    return true;
  }
  return envVal.toLowerCase() !== 'false' && envVal !== '0';
}

export function getWebhookSecret(): string {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || secret.trim().length === 0) {
    throw new Error('WEBHOOK_SECRET environment variable is not configured.');
  }
  return secret;
}

export function getTestToolsSecret(): string {
  const secret = process.env.TEST_TOOLS_SECRET;
  if (!secret || secret.trim().length === 0) {
    throw new Error('TEST_TOOLS_SECRET environment variable is not configured.');
  }
  return secret;
}

export function getSessionSecret(): string {
  const sessionSecret = process.env.SESSION_SECRET;
  if (sessionSecret && sessionSecret.trim().length > 0) {
    return sessionSecret;
  }
  return `session:${getTestToolsSecret()}`;
}
