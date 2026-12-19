import { Pipe, PipeTransform } from '@angular/core';

@Pipe({ name: 'hufPrice' })
export class HufPricePipe implements PipeTransform {
  private readonly formatter = new Intl.NumberFormat('hu-HU', {
    style: 'currency',
    currency: 'HUF',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  transform(value: number): string {
    return this.formatter.format(value);
  }
}
