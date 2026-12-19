import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { OrdersService } from '@admincore/services/orders.service';
import { ServicesService } from '@admincore/services/services.service';
import { AdminServiceDto } from '../../shared/data-transfer-objects/admin-service.dto';
import { CreateAdminOrderDto } from '../../shared/data-transfer-objects/create-admin-order.dto';
import { HufPricePipe } from '../../shared/pipes/huf-price.pipe';

type OrderType = 'package' | 'custom';

const notBlank: ValidatorFn = (control: AbstractControl<unknown>) =>
  typeof control.value === 'string' && control.value.trim().length === 0
    ? { required: true }
    : null;

const moneyPrecision: ValidatorFn = (control: AbstractControl<unknown>) => {
  const value = control.value;
  if (value === null || value === '') return null;
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.round(value * 100) / 100 === value
    ? null
    : { moneyPrecision: true };
};

@Component({
  selector: 'app-order-form',
  imports: [ReactiveFormsModule, RouterLink, HufPricePipe],
  templateUrl: './order-form.html',
  styleUrl: './order-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderForm implements OnInit {
  private readonly ordersService = inject(OrdersService);
  private readonly servicesService = inject(ServicesService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly services = signal<AdminServiceDto[]>([]);
  readonly isLoading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly isSaving = signal(false);
  readonly saveError = signal<string | null>(null);

  readonly form = new FormGroup({
    orderType: new FormControl<OrderType>('package', { nonNullable: true }),
    customerName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, notBlank, Validators.maxLength(100)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email, Validators.maxLength(255)],
    }),
    phoneNumber: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.maxLength(30),
        Validators.pattern(/^\+?[\s()-]*(?:[0-9][\s()-]*){7,15}$/),
      ],
    }),
    serviceId: new FormControl<number | null>(null, Validators.required),
    price: new FormControl<number | null>(null),
    summary: new FormControl('', { nonNullable: true, validators: Validators.maxLength(4000) }),
    message: new FormControl('', { nonNullable: true, validators: Validators.maxLength(4000) }),
  });

  private readonly orderType = toSignal(this.form.controls.orderType.valueChanges, {
    initialValue: 'package' as OrderType,
  });
  private readonly serviceId = toSignal(this.form.controls.serviceId.valueChanges, {
    initialValue: null,
  });
  readonly isCustomOrder = computed(() => this.orderType() === 'custom');
  readonly packageServices = computed(() =>
    this.services().filter((s) => s.serviceStatusCode === 1 && !s.isUniquePrice),
  );
  readonly customServices = computed(() =>
    this.services().filter((s) => s.serviceStatusCode === 1 && s.isUniquePrice),
  );
  readonly selectedPackage = computed(
    () => this.packageServices().find((s) => s.id === this.serviceId()) ?? null,
  );

  ngOnInit(): void {
    this.form.controls.orderType.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.changeOrderType());
    this.loadServices();
  }

  loadServices(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.servicesService
      .getAdminServices()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (services) => {
          this.services.set([...services].sort((a, b) => a.orderNumber - b.orderNumber));
          this.isLoading.set(false);
        },
        error: () => {
          this.loadError.set('Nem sikerült betölteni a szolgáltatásokat. Próbáld újra.');
          this.isLoading.set(false);
        },
      });
  }

  showError(field: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[field];
    return control.invalid && control.touched;
  }

  onSubmit(): void {
    if (this.isSaving() || this.isLoading() || this.loadError()) return;
    this.saveError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      queueMicrotask(() =>
        this.element.nativeElement.querySelector<HTMLElement>('.ng-invalid:not(form)')?.focus(),
      );
      return;
    }

    const value = this.form.getRawValue();
    const isCustomOrder = value.orderType === 'custom';
    const serviceId = value.serviceId;
    const validServices = isCustomOrder ? this.customServices() : this.packageServices();
    if (
      (serviceId !== null && !validServices.some((s) => s.id === serviceId)) ||
      (!isCustomOrder && serviceId === null)
    ) {
      this.saveError.set('Válassz elérhető szolgáltatást a listából.');
      return;
    }

    const dto: CreateAdminOrderDto = {
      customerName: value.customerName.trim(),
      email: value.email.trim(),
      phoneNumber: value.phoneNumber.trim(),
      isCustomOrder,
      serviceId,
      price: isCustomOrder ? value.price : null,
      summary: isCustomOrder ? value.summary.trim() : null,
      message: value.message.trim() || null,
    };

    this.isSaving.set(true);
    this.ordersService
      .createOrder(dto)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          void this.router.navigate(['/admin/megrendelesek', result.id]);
        },
        error: (error: unknown) => {
          this.saveError.set(this.getErrorMessage(error));
          this.isSaving.set(false);
        },
      });
  }

  private changeOrderType(): void {
    const isCustomOrder = this.form.controls.orderType.value === 'custom';
    this.form.controls.serviceId.reset(null);
    this.form.controls.price.reset(null);
    this.form.controls.summary.reset('');
    this.form.controls.serviceId.setValidators(isCustomOrder ? [] : [Validators.required]);
    this.form.controls.price.setValidators(
      isCustomOrder
        ? [
            Validators.required,
            Validators.min(0.01),
            Validators.max(999_999_999_999.99),
            moneyPrecision,
          ]
        : [],
    );
    this.form.controls.summary.setValidators(
      isCustomOrder
        ? [Validators.required, notBlank, Validators.maxLength(4000)]
        : [Validators.maxLength(4000)],
    );
    this.form.controls.serviceId.updateValueAndValidity();
    this.form.controls.price.updateValueAndValidity();
    this.form.controls.summary.updateValueAndValidity();
    this.saveError.set(null);
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.error && typeof error.error === 'object') {
      const body = error.error as { description?: unknown; errors?: Record<string, unknown> };
      if (typeof body.description === 'string' && body.description) return body.description;
      if (body.errors && typeof body.errors === 'object') {
        const messages = Object.values(body.errors).flatMap((value) =>
          Array.isArray(value)
            ? value.filter((item): item is string => typeof item === 'string')
            : [],
        );
        if (messages.length) return messages.join(' ');
      }
    }
    return 'Nem sikerült rögzíteni a megrendelést. Az adatok megmaradtak, próbáld újra.';
  }
}
