import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth.service';
import { VehiclePhotosComponent } from './vehicle-photos.component';

describe('VehiclePhotosComponent', () => {
  const api = environment.apiUrl;
  const tick = () => new Promise(resolve => setTimeout(resolve));

  async function setup(allowed = ['READ', 'WRITE', 'DELETE']) {
    TestBed.configureTestingModule({
      imports: [VehiclePhotosComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: { isDemoSession: signal(false), hasPermission: (_: string, level: string) => allowed.includes(level) } }],
    });
    const fixture = TestBed.createComponent(VehiclePhotosComponent);
    fixture.componentRef.setInput('vehicleId', '42');
    fixture.componentRef.setInput('editable', true);
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, http: TestBed.inject(HttpTestingController) };
  }

  const photo = (documentId: number, fileCategory = 'Profile Picture') => ({ documentId, fileName: `p${documentId}.jpg`, fileCategory, s3Link: 'data:,' });

  it('shows only profile pictures and hides upload once two exist', async () => {
    const { fixture, http } = await setup();
    http.expectOne(`${api}/document/asset-document/42`).flush([photo(1), photo(2), photo(3, 'Insurance')]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('img').length).toBe(2);
    expect(fixture.nativeElement.querySelector('input[type=file]')).toBeNull();
  });

  it('uploads in three steps and sends the S3 key, not the signed link', async () => {
    const { fixture, http } = await setup();
    http.expectOne(`${api}/document/asset-document/42`).flush([]);
    void fixture.componentInstance.upload([new File(['x'], 'front.jpg', { type: 'image/jpeg' })]);
    http.expectOne(`${api}/document/pre-signed-url`).flush({ fileName: 'front_1.jpg', s3Key: '42/front_1.jpg', preSignedUrl: 'https://s3.example/put' });
    await tick();
    const put = http.expectOne('https://s3.example/put');
    expect(put.request.method).toBe('PUT');
    put.flush('');
    await tick();
    const save = http.expectOne(`${api}/document/upload-document-data`);
    expect(save.request.body).toEqual({ assetId: 42, fileName: 'front_1.jpg', fileCategory: 'Profile Picture', s3Link: '42/front_1.jpg', expiration: null });
  });

  it('uploads several photos one after another, only as many as fit', async () => {
    const { fixture, http } = await setup();
    http.expectOne(`${api}/document/asset-document/42`).flush([photo(1)]);
    const files = ['a.jpg', 'b.jpg'].map(n => new File(['x'], n, { type: 'image/jpeg' }));
    void fixture.componentInstance.upload(files, 1);
    const slot = http.expectOne(`${api}/document/pre-signed-url`);
    expect(slot.request.body.fileName).toBe('a.jpg');
    slot.flush({ fileName: 'a_1.jpg', s3Key: '42/a_1.jpg', preSignedUrl: 'https://s3.example/put' });
    await tick();
    http.expectOne('https://s3.example/put').flush('');
    await tick();
    http.expectOne(`${api}/document/upload-document-data`).flush({});
    await tick();
    expect(http.match(`${api}/document/pre-signed-url`).length).toBe(0);
  });

  it('refuses a file that is not an image without calling the server', async () => {
    const { fixture, http } = await setup();
    http.expectOne(`${api}/document/asset-document/42`).flush([]);
    await fixture.componentInstance.upload([new File(['x'], 'notes.pdf', { type: 'application/pdf' })]);
    expect(http.match(`${api}/document/pre-signed-url`).length).toBe(0);
  });

  it('offers no upload or delete to a user who may only read documents', async () => {
    const { fixture, http } = await setup(['READ']);
    http.expectOne(`${api}/document/asset-document/42`).flush([photo(1)]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('img').length).toBe(1);
    expect(fixture.nativeElement.querySelector('[aria-label^="Delete"], input[type=file]')).toBeNull();
  });
});
