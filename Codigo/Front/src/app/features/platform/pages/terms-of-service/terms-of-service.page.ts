import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { SeoService } from '../../../../core/seo/seo.service';

@Component({
  selector: 'app-terms-of-service-page',
  imports: [RouterLink, MatIconModule, TranslatePipe],
  template: `
    <section class="legal">
      <a class="legal__back" routerLink="/">
        <mat-icon>arrow_back</mat-icon>
        {{ 'common.back' | translate }}
      </a>

      <header class="legal__head">
        <span class="legal__badge">Documento legal</span>
        <h1>Términos y Condiciones del Servicio ReservaYa</h1>
        <p class="legal__meta">
          <span>Última actualización: 29 de noviembre de 2026</span>
          <span>Aplican a todas las personas que usen la plataforma, en Colombia y en los países donde esté disponible.</span>
        </p>
      </header>

      <div class="legal__body">
        <h2><span class="legal__num">1</span> Objeto</h2>
        <p>
          ReservaYa es una plataforma SaaS multi-tenant que permite a negocios de servicios publicar su
          catálogo, gestionar agendas, recibir reservas por web y WhatsApp, y administrar cobros. Estos
          términos regulan el acceso a la plataforma, el portal público de cada negocio y el asistente de
          WhatsApp.
        </p>

        <h2><span class="legal__num">2</span> Registro y seguridad de la cuenta</h2>
        <p>
          Para crear una cuenta o un negocio debes proporcionar datos verdaderos, exactos y actualizados.
          Eres responsable de mantener la confidencialidad de tus credenciales y de todas las acciones
          realizadas con tu cuenta. El número de WhatsApp se verifica mediante un mensaje enviado desde
          el propio chat; el código de verificación nunca se muestra en el navegador.
        </p>

        <h2><span class="legal__num">3</span> Creación y administración de negocios</h2>
        <p>
          La creación de un negocio requiere aceptar expresamente la Política de Privacidad y Tratamiento
          de Datos Personales (Habeas Data) y estos Términos. Quien crea el tenant asume la calidad de
          dueño o administrador y responde por la información publicada, los precios, la disponibilidad,
          las políticas de cancelación y la atención a sus clientes.
        </p>
        <p>
          No está permitido publicar nombres, descripciones ni otros campos visibles al público que
          contengan palabras groseras, insultos o referencias sexuales. ReservaYa puede rechazar o retirar
          ese contenido sin perjuicio de otras acciones disponibles.
        </p>

        <h2><span class="legal__num">4</span> Reservas y pagos</h2>
        <p>
          Las reservas están sujetas a disponibilidad y a las reglas que cada negocio configure. Los
          cobros, reembolsos y cancelaciones se rigen por la política que el negocio muestra al cliente al
          momento de reservar. ReservaYa facilita la gestión del pago, pero no sustituye las obligaciones
          legales del negocio frente al consumidor.
        </p>

        <h2><span class="legal__num">5</span> Uso aceptable</h2>
        <p>
          Te comprometes a no usar la plataforma para actividades ilícitas, suplantación, spam, carga
          masiva automatizada no autorizada, introducción de malware ni intentos de acceder a datos de
          otros tenants. Cada negocio maneja su propia información y debe mantener el aislamiento de sus
          datos.
        </p>

        <h2><span class="legal__num">6</span> Propiedad intelectual</h2>
        <p>
          La plataforma, su código, diseño, marcas y documentación son propiedad de ReservaYa o de sus
          licenciantes. El contenido que subas sigue siendo tuyo, pero nos otorgas una licencia limitada
          para alojarlo, mostrarlo y transmitirlo con el fin de prestar el servicio.
        </p>

        <h2><span class="legal__num">7</span> Datos personales</h2>
        <p>
          El tratamiento de datos personales se rige por la
          <a routerLink="/privacidad">Política de Privacidad y Tratamiento de Datos Personales</a>.
          ReservaYa aplica como estándar internacional el RGPD de la Unión Europea y las leyes equivalentes
          que apliquen según el país del tenant, y en Colombia cumple la Ley 1581 de 2012, la Ley 1266 de
          2008 y sus decretos reglamentarios.
        </p>

        <h2><span class="legal__num">8</span> Disponibilidad y responsabilidad</h2>
        <p>
          Procuramos mantener el servicio disponible y seguro, pero no garantizamos funcionamiento
          ininterrumpido. ReservaYa no responde por daños derivados de información incorrecta publicada
          por un negocio, ni por acuerdos que se hagan fuera de la plataforma, dentro de los límites que
          permita la ley aplicable.
        </p>

        <h2><span class="legal__num">9</span> Cambios en los términos</h2>
        <p>
          Podemos actualizar estos términos para reflejar cambios legales o funcionales. La versión vigente
          siempre estará publicada en la plataforma con su fecha de actualización. Los cambios sustanciales
          se comunicarán a los usuarios antes de entrar en vigor cuando la ley lo exija.
        </p>

        <h2><span class="legal__num">10</span> Ley aplicable</h2>
        <p>
          Estos términos se interpretan conforme a la legislación de Colombia, sin desconocer las normas
          imperativas de protección al consumidor o de datos personales que apliquen en el país de cada
          usuario. Cualquier controversia se buscará resolver primero de forma amistosa a través de
          soporte&#64;reservaya.com.
        </p>

        <p class="legal__sign">Todos los derechos reservados © ReservaYa.</p>
      </div>
    </section>
  `,
  styles: `
    .legal {
      max-width: 820px;
      margin: 0 auto;
      padding: 40px 20px 96px;
    }
    .legal__back {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--mat-sys-primary);
      text-decoration: none;
      font-weight: 500;
      margin-bottom: 28px;
    }
    .legal__back mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .legal__head {
      padding: 28px 0 24px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      margin-bottom: 12px;
    }
    .legal__badge {
      display: inline-block;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--mat-sys-on-primary-container);
      background: var(--mat-sys-primary-container);
      margin-bottom: 16px;
    }
    .legal__head h1 {
      font-size: clamp(1.6rem, 4vw, 2.3rem);
      line-height: 1.15;
      letter-spacing: -0.02em;
      margin: 0 0 18px;
    }
    .legal__meta {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font-size: 14px;
      line-height: 1.6;
    }
    .legal__body h2 {
      display: flex;
      align-items: baseline;
      gap: 12px;
      font-size: 1.35rem;
      margin: 40px 0 14px;
    }
    .legal__num {
      flex: none;
      display: inline-grid;
      place-items: center;
      width: 30px;
      height: 30px;
      border-radius: 10px;
      font-size: 14px;
      font-weight: 700;
      color: var(--mat-sys-primary);
      background: var(--mat-sys-primary-container);
    }
    .legal__body p {
      line-height: 1.75;
      margin: 0 0 14px;
    }
    .legal__body a {
      color: var(--mat-sys-primary);
    }
    .legal__sign {
      margin-top: 40px !important;
      font-weight: 600;
      color: var(--mat-sys-primary) !important;
    }
    @media (max-width: 640px) {
      .legal {
        padding: 24px 16px 72px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TermsOfServicePage {
  private readonly seo = inject(SeoService);

  constructor() {
    this.seo.setPageMeta({
      title: 'Términos y Condiciones del Servicio · ReservaYa',
      description:
        'Conoce las reglas de uso de ReservaYa, la creación de negocios, las reservas y el tratamiento de datos personales.',
      type: 'website',
    });
  }
}
