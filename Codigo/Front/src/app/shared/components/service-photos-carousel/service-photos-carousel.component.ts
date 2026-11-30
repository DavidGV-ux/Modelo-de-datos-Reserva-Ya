import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-service-photos-carousel',
  imports: [MatButtonModule, MatIconModule, TranslatePipe],
  template: `
    @if (visible().length) {
      <div class="carousel">
        <img [src]="current()" [alt]="alt()" loading="lazy" crossorigin="anonymous" />
        @if (visible().length > 1) {
          <button
            mat-icon-button
            type="button"
            class="carousel__nav carousel__nav--prev"
            [attr.aria-label]="'common.previous' | translate"
            (click)="previous()"
          >
            <mat-icon>chevron_left</mat-icon>
          </button>
          <button
            mat-icon-button
            type="button"
            class="carousel__nav carousel__nav--next"
            [attr.aria-label]="'common.next' | translate"
            (click)="next()"
          >
            <mat-icon>chevron_right</mat-icon>
          </button>
          <div class="carousel__dots">
            @for (photo of visible(); track $index) {
              <button
                type="button"
                class="carousel__dot"
                [class.carousel__dot--active]="index() === $index"
                [attr.aria-label]="($index + 1) + ''"
                [attr.aria-current]="index() === $index ? 'true' : null"
                (click)="go($index)"
              ></button>
            }
          </div>
        }
      </div>
    }
  `,
  styles: `
    .carousel {
      position: relative;
      line-height: 0;
      background: var(--mat-sys-surface-variant);
    }

    img {
      width: 100%;
      aspect-ratio: 4 / 3;
      object-fit: cover;
      display: block;
    }

    .carousel__nav {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      background: color-mix(in srgb, var(--mat-sys-surface) 82%, transparent);
      line-height: normal;
    }

    .carousel__nav--prev {
      left: 4px;
    }

    .carousel__nav--next {
      right: 4px;
    }

    .carousel__dots {
      position: absolute;
      bottom: 8px;
      left: 0;
      right: 0;
      display: flex;
      justify-content: center;
      gap: 6px;
    }

    .carousel__dot {
      width: 8px;
      height: 8px;
      padding: 0;
      border: none;
      border-radius: 50%;
      background: color-mix(in srgb, var(--mat-sys-surface) 60%, transparent);
      cursor: pointer;
    }

    .carousel__dot--active {
      background: var(--mat-sys-primary);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServicePhotosCarousel {
  readonly photos = input<Array<string | null>>([]);
  readonly alt = input('');

  protected readonly index = signal(0);
  protected readonly visible = computed(() => this.photos().filter((url): url is string => Boolean(url)));
  protected readonly current = computed(() => this.visible()[Math.min(this.index(), this.visible().length - 1)] ?? '');

  protected previous(): void {
    this.index.update((value) => (value - 1 + this.visible().length) % this.visible().length);
  }

  protected next(): void {
    this.index.update((value) => (value + 1) % this.visible().length);
  }

  protected go(position: number): void {
    this.index.set(Math.min(position, this.visible().length - 1));
  }
}
