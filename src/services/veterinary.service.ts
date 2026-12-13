import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; 
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
export const getNearbyPartnerVeterinaries = async (lat: number, lng: number, radius: number = 7000) => {
  const activeVets = await prisma.veterinaryPlace.findMany({
    where: { isActive: true },
  });
  return activeVets
    .filter((vet) => calculateDistanceMeters(lat, lng, vet.lat, vet.lng) <= radius)
    .map((vet) => ({
      id: vet.externalId || `partner_${vet.id}`,
      name: vet.name,
      address: vet.address,
      location: {
        lat: vet.lat,
        lng: vet.lng,
      },
      tier: vet.tier,
      phone: vet.phone,
      openingHours: vet.openingHours,
      imageUrl: vet.imageUrl,
      description: vet.description,
    }));
};
export const createVeterinaryPlace = async (data: any) => {
  return prisma.veterinaryPlace.create({ data });
};
export const updateVeterinaryPlace = async (id: number, data: any) => {
  return prisma.veterinaryPlace.update({
    where: { id },
    data,
  });
};
export const deleteVeterinaryPlace = async (id: number) => {
  return prisma.veterinaryPlace.update({
    where: { id },
    data: { isActive: false },
  });
};