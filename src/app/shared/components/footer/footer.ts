import { Component } from '@angular/core';
import { APP_VERSION } from '@core/app-version';

@Component({
  selector: 'app-footer',
  imports: [],
  templateUrl: './footer.html',
  styleUrl: './footer.css',
})
export class Footer {
  appVersion = APP_VERSION;
}
