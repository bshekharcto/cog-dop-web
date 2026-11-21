import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { I18nService } from './core/i18n/i18n.service';
import { ToasterComponent } from './ui/toast';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, ToasterComponent],
  template: `<router-outlet /><ui-toaster />`,
})
export class AppComponent {
  /** Starts the English / Hindi engine. */
  constructor(_i18n: I18nService) {}
}
