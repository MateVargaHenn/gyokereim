export interface CreateAdminOrderDto {
  customerName: string;
  email: string;
  phoneNumber: string;
  isCustomOrder: boolean;
  serviceId: number | null;
  price: number | null;
  summary: string | null;
  message: string | null;
}

export interface CreateAdminOrderResponseDto {
  id: number;
}
