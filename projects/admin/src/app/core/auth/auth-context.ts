import { HttpContextToken } from '@angular/common/http';

// Route guards return their own login redirect when session validation fails.
export const SKIP_AUTH_REDIRECT = new HttpContextToken<boolean>(() => false);
