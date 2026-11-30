import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { ServicePhotosCarousel } from './service-photos-carousel.component';

describe('ServicePhotosCarousel', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ServicePhotosCarousel],
      providers: [provideTranslateService({ lang: 'es', fallbackLang: 'es' })],
    }).compileComponents();
  });

  it('muestra solo las fotos presentes y navega entre ellas', () => {
    const fixture = TestBed.createComponent(ServicePhotosCarousel);
    fixture.componentRef.setInput('photos', ['foto-1.webp', null, 'foto-2.webp']);
    fixture.componentRef.setInput('alt', 'Cafe y pintura');
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelectorAll('.carousel__dot').length).toBe(2);
    expect(element.querySelector('img')?.getAttribute('src')).toBe('foto-1.webp');

    (element.querySelector('.carousel__nav--next') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(element.querySelector('img')?.getAttribute('src')).toBe('foto-2.webp');
  });
});
