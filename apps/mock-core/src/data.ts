// All data is fictional. Account/card numbers are invented test values.
export const customers = [
  { id: 'C-1001', name: 'Amira Haddad', segment: 'retail', email: 'amira.haddad@example.test', phone: '+971-50-555-0101', accountNumber: 'MB00-4417-1100-2201', openedOn: '2019-03-14' },
  { id: 'C-1002', name: 'Tomas Weber', segment: 'premier', email: 'tomas.weber@example.test', phone: '+971-50-555-0102', accountNumber: 'MB00-4417-1100-2202', openedOn: '2015-11-02' },
  { id: 'C-1003', name: 'Priya Nair', segment: 'retail', email: 'priya.nair@example.test', phone: '+971-50-555-0103', accountNumber: 'MB00-4417-1100-2203', openedOn: '2021-06-30' },
];

export const cards = [
  { id: 'K-2001', customerId: 'C-1001', last4: '4821', type: 'debit', status: 'active', expiry: '2027-08' },
  { id: 'K-2002', customerId: 'C-1002', last4: '7730', type: 'credit', status: 'active', expiry: '2026-12' },
  { id: 'K-2003', customerId: 'C-1003', last4: '1159', type: 'credit', status: 'blocked', expiry: '2028-02' },
];

export const payments = [
  { id: 'P-3001', customerId: 'C-1001', amount: 1250.0, currency: 'AED', status: 'completed', beneficiary: 'Al Noor Utilities', createdAt: '2026-11-28T09:12:00Z' },
  { id: 'P-3002', customerId: 'C-1002', amount: 8400.0, currency: 'AED', status: 'pending', beneficiary: 'Harbour Realty', createdAt: '2026-12-18T14:03:00Z' },
  { id: 'P-3003', customerId: 'C-1003', amount: 310.5, currency: 'AED', status: 'failed', beneficiary: 'Metro Telecom', createdAt: '2026-12-10T08:45:00Z' },
];

export const transactions = [
  { id: 'T-1', customerId: 'C-1001', date: '2026-12-15', description: 'Grocery Mart', amount: -182.4, currency: 'AED' },
  { id: 'T-2', customerId: 'C-1001', date: '2026-12-12', description: 'Intl card fee', amount: -25.0, currency: 'AED' },
  { id: 'T-3', customerId: 'C-1001', date: '2026-12-01', description: 'Salary', amount: 14500.0, currency: 'AED' },
  { id: 'T-4', customerId: 'C-1002', date: '2026-12-17', description: 'Fuel Station', amount: -240.0, currency: 'AED' },
  { id: 'T-5', customerId: 'C-1003', date: '2026-12-09', description: 'Online Store', amount: -999.0, currency: 'AED' },
];
