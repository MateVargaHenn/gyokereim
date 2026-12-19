import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { OrdersService } from '@admincore/services/orders.service';
import { ServicesService } from '@admincore/services/services.service';
import { AdminServiceDto } from '../../shared/data-transfer-objects/admin-service.dto';
import { CreateAdminOrderResponseDto } from '../../shared/data-transfer-objects/create-admin-order.dto';
import { OrderForm } from './order-form';

const catalog: AdminServiceDto[] = [
  {
    id: 1,
    name: 'Családfakutatás',
    shortDescription: '',
    description: '',
    slug: 'csaladfa',
    price: 108000,
    originalPrice: 144000,
    isUniquePrice: false,
    orderNumber: 1,
    serviceStatusCode: 1,
  },
  {
    id: 2,
    name: 'Egyedi kutatás',
    shortDescription: '',
    description: '',
    slug: 'egyedi',
    price: 0,
    originalPrice: null,
    isUniquePrice: true,
    orderNumber: 2,
    serviceStatusCode: 1,
  },
  {
    id: 3,
    name: 'Inaktív csomag',
    shortDescription: '',
    description: '',
    slug: 'inaktiv',
    price: 100,
    originalPrice: null,
    isUniquePrice: false,
    orderNumber: 3,
    serviceStatusCode: 2,
  },
];

describe('OrderForm', () => {
  let fixture: ComponentFixture<OrderForm>;
  let component: OrderForm;
  let createOrder: ReturnType<typeof vi.fn>;
  let getServices: ReturnType<typeof vi.fn>;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    createOrder = vi.fn().mockReturnValue(of({ id: 42 }));
    getServices = vi.fn().mockReturnValue(of(catalog));
    await TestBed.configureTestingModule({
      imports: [OrderForm],
      providers: [
        provideRouter([]),
        { provide: OrdersService, useValue: { createOrder } },
        { provide: ServicesService, useValue: { getAdminServices: getServices } },
      ],
    }).compileComponents();
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(OrderForm);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.form.patchValue({
      customerName: '  Ügyfél  ',
      email: 'ugyfel@example.com',
      phoneNumber: '+36 30 123 4567',
    });
  });

  it('uses the package catalog price for display and leaves price selection to the server', () => {
    component.form.controls.serviceId.setValue(1);
    component.form.controls.price.setValue(1);
    component.form.controls.message.setValue('  Egyeztetett megjegyzés  ');
    fixture.detectChanges();
    expect(component.selectedPackage()?.price).toBe(108000);
    expect(fixture.nativeElement.textContent).toContain('108');
    component.onSubmit();
    expect(createOrder).toHaveBeenCalledWith({
      customerName: 'Ügyfél',
      email: 'ugyfel@example.com',
      phoneNumber: '+36 30 123 4567',
      isCustomOrder: false,
      serviceId: 1,
      price: null,
      summary: null,
      message: 'Egyeztetett megjegyzés',
    });
    expect(navigate).toHaveBeenCalledWith(['/admin/megrendelesek', 42]);
  });

  it('requires both an amount and a nonblank summary for a custom quote', () => {
    component.form.controls.orderType.setValue('custom');
    component.onSubmit();
    expect(createOrder).not.toHaveBeenCalled();
    expect(component.showError('price')).toBe(true);
    expect(component.showError('summary')).toBe(true);
    component.form.patchValue({ price: 75000, summary: '   ' });
    component.onSubmit();
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('creates a custom quote without requiring a catalog service', () => {
    component.form.controls.orderType.setValue('custom');
    component.form.patchValue({ price: 75000.5, summary: '  Levéltári kutatás  ' });
    component.onSubmit();
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        isCustomOrder: true,
        serviceId: null,
        price: 75000.5,
        summary: 'Levéltári kutatás',
        message: null,
      }),
    );
  });

  it('can link a custom quote to a service with unique pricing', () => {
    component.form.controls.orderType.setValue('custom');
    component.form.patchValue({ serviceId: 2, price: 75000, summary: 'Kutatás' });
    component.onSubmit();
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ serviceId: 2, price: 75000 }),
    );
  });

  it('clears custom pricing when switching back to a package', () => {
    component.form.controls.orderType.setValue('custom');
    component.form.patchValue({ serviceId: 2, price: 75000, summary: 'Kutatás' });
    component.form.controls.orderType.setValue('package');
    expect(component.form.controls.price.value).toBeNull();
    expect(component.form.controls.summary.value).toBe('');
    expect(component.form.controls.serviceId.invalid).toBe(true);
    component.form.controls.serviceId.setValue(1);
    component.onSubmit();
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ price: null, summary: null, serviceId: 1, isCustomOrder: false }),
    );
  });

  it.each([0, -1, 0.001, Infinity, 1_000_000_000_000])(
    'rejects invalid quote amount %s',
    (price) => {
      component.form.controls.orderType.setValue('custom');
      component.form.patchValue({ price, summary: 'Kutatás' });
      component.onSubmit();
      expect(createOrder).not.toHaveBeenCalled();
    },
  );

  it('prevents a second submission while saving', () => {
    const pending = new Subject<CreateAdminOrderResponseDto>();
    createOrder.mockReturnValue(pending);
    component.form.controls.serviceId.setValue(1);
    component.onSubmit();
    component.onSubmit();
    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(component.isSaving()).toBe(true);
  });

  it('retains the entered data and allows retry after a save error', () => {
    createOrder.mockReturnValueOnce(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: { description: 'A csomag időközben inaktív lett.' },
          }),
      ),
    );
    component.form.controls.serviceId.setValue(1);
    component.onSubmit();
    expect(component.isSaving()).toBe(false);
    expect(component.saveError()).toBe('A csomag időközben inaktív lett.');
    expect(component.form.controls.customerName.value).toBe('  Ügyfél  ');
    component.onSubmit();
    expect(createOrder).toHaveBeenCalledTimes(2);
  });

  it('excludes inactive services and rejects a service from the wrong pricing mode', () => {
    expect(component.packageServices().map((s) => s.id)).toEqual([1]);
    expect(component.customServices().map((s) => s.id)).toEqual([2]);
    component.form.controls.serviceId.setValue(2);
    component.onSubmit();
    expect(createOrder).not.toHaveBeenCalled();
    expect(component.saveError()).toBeTruthy();
  });

  it('shows a service loading error and supports retry without discarding form values', () => {
    getServices.mockReturnValueOnce(throwError(() => new Error('network')));
    component.loadServices();
    expect(component.loadError()).toBeTruthy();
    component.loadServices();
    expect(component.loadError()).toBeNull();
    expect(component.form.controls.customerName.value).toBe('  Ügyfél  ');
  });
});
