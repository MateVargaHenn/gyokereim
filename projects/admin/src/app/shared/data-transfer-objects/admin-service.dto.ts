export interface AdminServiceDto {
  id: number;
  name: string;
  shortDescription: string;
  description: string;
  slug: string;
  price: number;
  originalPrice: number | null;
  isUniquePrice: boolean;
  orderNumber: number;
  serviceStatusCode: number;
}