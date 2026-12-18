export interface CreateServiceDto {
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