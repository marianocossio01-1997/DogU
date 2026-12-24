import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
export class CountryConfigService {
  static async getPricingByCountryCode(countryCode: string) {
    const country = await prisma.countryConfig.findUnique({
      where: { country_code: countryCode.toUpperCase() },
      include: { pricing_configs: true },
    });
    if (!country || !country.is_active) {
      throw new Error(`El país '${countryCode}' no existe o no está activo`);
    }
    const pricing = country.pricing_configs[0];
    const rate = country.exchange_rate;
    return {
      country: country.country_name,
      country_code: country.country_code,
      currency_code: country.currency_code,
      currency_symbol: country.currency_symbol,
      exchange_rate: rate,
      pricing_usd: {
        base_fare: pricing?.base_fare_usd ?? 0.01,
        km_value: pricing?.km_value_usd ?? 1,
        min_value: pricing?.min_value_usd ?? 0.01,
        night_surge_rate: pricing?.night_surge_rate ?? 0.15,
        rain_surge_rate: pricing?.rain_surge_rate ?? 0.20,
        two_pets_surge_rate: pricing?.two_pets_surge_rate ?? 0.20,
        emergency_surge_rate: pricing?.emergency_surge_rate ?? 0.20,
        cow_surge_rate: pricing?.cow_surge_rate ?? 0.30,
        bull_surge_rate: pricing?.bull_surge_rate ?? 0.30,
        pig_surge_rate: pricing?.pig_surge_rate ?? 0.30,
        horse_surge_rate: pricing?.horse_surge_rate ?? 0.30,
        chicken_surge_rate: pricing?.chicken_surge_rate ?? 0.30,
        business_extra_animal_rate: pricing?.business_extra_animal_rate ?? 0.05,
      },
      pricing_local: {
        base_fare: (pricing?.base_fare_usd ?? 0.01) * rate,
        km_value: (pricing?.km_value_usd ?? 1) * rate,
        min_value: (pricing?.min_value_usd ?? 0.01) * rate,
        night_surge_rate: pricing?.night_surge_rate ?? 0.15,
        rain_surge_rate: pricing?.rain_surge_rate ?? 0.20,
        two_pets_surge_rate: pricing?.two_pets_surge_rate ?? 0.20,
        emergency_surge_rate: pricing?.emergency_surge_rate ?? 0.20,
        cow_surge_rate: pricing?.cow_surge_rate ?? 0.30,
        bull_surge_rate: pricing?.bull_surge_rate ?? 0.30,
        pig_surge_rate: pricing?.pig_surge_rate ?? 0.30,
        horse_surge_rate: pricing?.horse_surge_rate ?? 0.30,
        chicken_surge_rate: pricing?.chicken_surge_rate ?? 0.30,
        business_extra_animal_rate: pricing?.business_extra_animal_rate ?? 0.05,
      },
    };
  }
  static async updateExchangeRate(countryCode: string, exchangeRate: number) {
    return await prisma.countryConfig.update({
      where: { country_code: countryCode.toUpperCase() },
      data: { exchange_rate: exchangeRate },
    });
  }
}