import { Router, Request, Response } from 'express';
import { SupplierHotel } from '../types';

const SUPPLIER_A_HOTELS: SupplierHotel[] = [
  { hotelId: 'a1', name: 'Holtin', price: 6000, city: 'delhi', commissionPct: 10 },
  { hotelId: 'a2', name: 'Radison', price: 5900, city: 'delhi', commissionPct: 13 },
  { hotelId: 'a3', name: 'Taj Palace', price: 8200, city: 'delhi', commissionPct: 15 },
  { hotelId: 'a4', name: 'Oberoi', price: 9500, city: 'mumbai', commissionPct: 12 },
  { hotelId: 'a5', name: 'Trident', price: 7800, city: 'mumbai', commissionPct: 11 },
];

const SUPPLIER_B_HOTELS: SupplierHotel[] = [
  { hotelId: 'b1', name: 'Holtin', price: 5340, city: 'delhi', commissionPct: 20 },
  { hotelId: 'b2', name: 'Radison', price: 6200, city: 'delhi', commissionPct: 18 },
  { hotelId: 'b3', name: 'Marriott', price: 7100, city: 'delhi', commissionPct: 14 },
  { hotelId: 'b4', name: 'Oberoi', price: 9200, city: 'mumbai', commissionPct: 16 },
  { hotelId: 'b5', name: 'ITC Grand', price: 8800, city: 'mumbai', commissionPct: 19 },
];

function createSupplierHandler(
  supplierName: string,
  hotels: SupplierHotel[],
  envFailFlag: string
) {
  return (req: Request, res: Response): void => {
    const shouldFail =
      req.query.fail === 'true' || process.env[envFailFlag] === 'true';

    if (shouldFail) {
      res.status(503).json({ error: `${supplierName} is temporarily unavailable` });
      return;
    }

    const city = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';
    const filtered = city
      ? hotels.filter((hotel) => hotel.city.toLowerCase() === city)
      : hotels;

    res.json(filtered);
  };
}

export const suppliersRouter = Router();

suppliersRouter.get(
  '/supplierA/hotels',
  createSupplierHandler('Supplier A', SUPPLIER_A_HOTELS, 'SUPPLIER_A_DOWN')
);

suppliersRouter.get(
  '/supplierB/hotels',
  createSupplierHandler('Supplier B', SUPPLIER_B_HOTELS, 'SUPPLIER_B_DOWN')
);

