export interface Plan {
  id: string;
  name: string;
  price: number;
  maxCustomers: number;
  maxStaff: number;
  maxRouters: number;
  trialDays: number;
}

export const PLANS: Plan[] = [
  {
    id: 'trial',
    name: 'Trial (14 Hari)',
    price: 0,
    maxCustomers: 15,
    maxStaff: 2,
    maxRouters: 1,
    trialDays: 14
  },
  {
    id: 'starter',
    name: 'Starter Plan',
    price: 150000, // Rp 150.000 / bln
    maxCustomers: 150,
    maxStaff: 5,
    maxRouters: 3,
    trialDays: 0
  },
  {
    id: 'pro',
    name: 'Pro Plan',
    price: 300000, // Rp 300.000 / bln
    maxCustomers: 500,
    maxStaff: 15,
    maxRouters: 10,
    trialDays: 0
  },
  {
    id: 'enterprise',
    name: 'Enterprise Plan',
    price: 750000, // Rp 750.000 / bln
    maxCustomers: 5000,
    maxStaff: 100,
    maxRouters: 50,
    trialDays: 0
  }
];

export function getPlanById(id: string): Plan {
  return PLANS.find(p => p.id === id) || PLANS[0];
}
