import { DEMO_AUTH_USER, getStoreState, setStoreState, simulateDelay } from './dataStore';
import type { AuthUser, Merchant, OperatingMode } from '../types';

export const authService = {
  async login(email: string, password: string): Promise<AuthUser> {
    await simulateDelay(320);
    if (!email.trim() || !password.trim()) {
      throw new Error('Please enter both your email address and password.');
    }
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }
    const initials = email
      .split('@')[0]
      .slice(0, 2)
      .toUpperCase();
    const user: AuthUser =
      email.toLowerCase() === DEMO_AUTH_USER.email
        ? DEMO_AUTH_USER
        : {
            id: `usr_${Date.now()}`,
            name: email.split('@')[0].replace(/[._]/g, ' '),
            email: email.trim(),
            role: 'Owner',
            avatarInitials: initials || 'US',
          };
    setStoreState((prev) => ({ ...prev, user }));
    return user;
  },

  async register(name: string, email: string, password: string): Promise<AuthUser> {
    await simulateDelay(340);
    if (!name.trim() || !email.trim() || password.length < 6) {
      throw new Error('Complete your name, valid email, and a password of at least 6 characters.');
    }
    const initials = name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    const user: AuthUser = {
      id: `usr_${Date.now()}`,
      name: name.trim(),
      email: email.trim(),
      role: 'Owner',
      avatarInitials: initials || 'US',
    };
    setStoreState((prev) => ({ ...prev, user }));
    return user;
  },

  async requestPasswordReset(email: string): Promise<void> {
    await simulateDelay(260);
    if (!email.trim() || !email.includes('@')) {
      throw new Error('Enter a valid email address to receive a reset link.');
    }
  },

  async resetPassword(newPassword: string): Promise<void> {
    await simulateDelay(260);
    if (newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
  },

  async logout(): Promise<void> {
    await simulateDelay(120);
    setStoreState((prev) => ({ ...prev, user: null }));
  },

  async completeOnboarding(input: {
    businessName: string;
    businessType: string;
    country: string;
    currency: string;
    operatingMode: OperatingMode;
    initialProducts: { name: string; baseUnit: string; expectedQuantity: number | null; price?: number }[];
  }): Promise<Merchant> {
    await simulateDelay(280);
    const now = new Date().toISOString();
    const merchantId = `mer_${Date.now()}`;
    const newMerchant: Merchant = {
      id: merchantId,
      name: input.businessName.trim(),
      businessType: input.businessType.trim() || 'Retail Shop',
      location: 'Lagos',
      country: input.country.trim() || 'Nigeria',
      currency: input.currency.trim() || 'NGN',
      timezone: 'Africa/Lagos',
      operatingMode: input.operatingMode,
      onboardingCompleted: true,
      preferences: {
        lowStockDefaultThreshold: 10,
        preferredUnits: ['pieces', 'packs', 'cartons', 'bottles', 'kg'],
        allowNegativeStock: false,
        defaultPaymentMethods: ['Cash', 'Transfer', 'POS', 'Credit / unpaid', 'Other'],
        requireUnitPricesOnSales: false,
        notifications: {
          lowStockAlerts: true,
          verificationDueReminders: true,
          syncIssueAlerts: true,
        },
      },
    };

    const createdProducts = input.initialProducts
      .filter((p) => p.name.trim())
      .map((p, idx) => ({
        id: `prod_${Date.now()}_${idx}`,
        merchantId,
        name: p.name.trim(),
        baseUnit: p.baseUnit || 'pieces',
        expectedQuantity: p.expectedQuantity,
        lowStockThreshold: 5,
        defaultSellingPrice: p.price,
        aliases: [],
        status: {
          confidence: (p.expectedQuantity !== null ? 'Verified' : 'Unknown') as 'Verified' | 'Unknown',
          quantityState: (p.expectedQuantity === 0
            ? 'Out of stock'
            : p.expectedQuantity !== null && p.expectedQuantity <= 5
            ? 'Low stock'
            : 'In stock') as 'In stock' | 'Low stock' | 'Out of stock',
          confidenceReason:
            p.expectedQuantity !== null
              ? 'Opening stock entered during onboarding.'
              : 'Added during onboarding without physical count.',
          lastVerifiedAt: p.expectedQuantity !== null ? now : null,
        },
        updatedAt: now,
      }));

    setStoreState((prev) => ({
      ...prev,
      merchants: [...prev.merchants, newMerchant],
      activeMerchantId: merchantId,
      products: [...createdProducts, ...prev.products],
    }));

    return newMerchant;
  },

  switchActiveMerchant(merchantId: string): void {
    const exists = getStoreState().merchants.some((m) => m.id === merchantId);
    if (exists) {
      setStoreState((prev) => ({ ...prev, activeMerchantId: merchantId }));
    }
  },
};
