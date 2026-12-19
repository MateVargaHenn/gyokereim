import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { OrdersService } from './orders.service';
import { environment } from '../../../environments/environment';

describe('OrdersService', () => {
  let service: OrdersService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OrdersService);
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('posts the admin order and returns its created identifier', () => {
    const dto = {
      customerName: 'Ügyfél',
      email: 'ugyfel@example.com',
      phoneNumber: '+36301234567',
      isCustomOrder: true,
      serviceId: null,
      price: 75000,
      summary: 'Kutatás',
      message: null,
    };
    service.createOrder(dto).subscribe((result) => expect(result.id).toBe(42));
    const request = TestBed.inject(HttpTestingController).expectOne(
      `${environment.apiUrl}/services/admin/orders`,
    );
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(dto);
    request.flush({ id: 42 }, { status: 201, statusText: 'Created' });
  });
});
