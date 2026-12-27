import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from 'libphonenumber-js/min';

export const phoneRegions = Object.fromEntries(getCountries().map(region => [region, getCountryCallingCode(region)]));

export function normalizeSmsSender(sender, region) {
  if (typeof sender !== 'string' || sender.length > 160 || !Object.hasOwn(phoneRegions, region)) return null;
  // A region is optional. When explicitly selected, the sender must be a phone number.
  const phone = parsePhoneNumberFromString(sender, { defaultCountry: region, extract: false });
  if (!phone?.isPossible() || phone.ext || phone.countryCallingCode !== phoneRegions[region]) return null;
  return phone.number;
}
