export const CURRENCIES = [
  { code: 'INR', symbol: '₹' },
  { code: 'USD', symbol: '$' },
  { code: 'EUR', symbol: '€' },
  { code: 'GBP', symbol: '£' },
  { code: 'AED', symbol: 'AED' },
];

export const TO_INR_RATE = {
  INR: 1,
  USD: 94.45,
  EUR: 107.2,
  GBP: 125.4,
  AED: 25.72,
};

export function convertAmount(amount, fromCurrency, toCurrency) {
  const fromRate = TO_INR_RATE[fromCurrency] || 1;
  const toRate = TO_INR_RATE[toCurrency] || 1;
  const amountInInr = amount * fromRate;
  return amountInInr / toRate;
}

export function formatCurrency(amount, currencyCode) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: currencyCode,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
