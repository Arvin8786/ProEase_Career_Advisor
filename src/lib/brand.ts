/**
 * Brand constants, the one place to change the product name or logo.
 * The logo artwork itself is public/brand/logo.svg: replace that file (and
 * run the icon script described in README) to change it everywhere.
 */
export const BRAND = {
  name: 'ProEase',
  product: 'Career Advisor',
  company: 'ProEase Labs',
  logoUrl: `${import.meta.env.BASE_URL}brand/logo.svg`,
} as const;
