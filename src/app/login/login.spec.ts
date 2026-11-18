import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Login } from './login';

describe('Login', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
  });
  it('validates fields and shows errors on submission', () => {
    const fixture = TestBed.createComponent(Login);
    fixture.componentInstance.submit();
    fixture.detectChanges();
    expect(fixture.componentInstance.form.invalid).toBe(true);
    expect(fixture.nativeElement.querySelector('#email-error').textContent).toContain('Veuillez');
    expect(fixture.nativeElement.querySelector('#password-error').textContent).toContain('Veuillez');
    fixture.componentInstance.form.controls.email.setValue('invalide');
    expect(fixture.componentInstance.form.controls.email.hasError('email')).toBe(true);
  });

  it('toggles password visibility without submitting', () => {
    const fixture = TestBed.createComponent(Login);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.visibility').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#password').type).toBe('text');
    expect(fixture.componentInstance.notice()).toBe('');
    fixture.nativeElement.querySelector('.visibility').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#password').type).toBe('password');
  });

  it('sends the login request and reports success', () => {
    const component = TestBed.createComponent(Login).componentInstance;
    component.form.setValue({ email: 'prenom.nom@devoteam.com', password: 'test-password' });
    component.submit();
    expect(component.form.valid).toBe(true);
    expect(component.loading()).toBe(true);
    const http = TestBed.inject(HttpTestingController);
    const request = http.expectOne('http://localhost:8081/api/auth/login');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(component.form.getRawValue());
    request.flush({
      accessToken: 'test-token',
      tokenType: 'Bearer',
      expiresIn: 900,
      user: { id: 1, firstName: 'Prénom', lastName: 'Nom', email: 'prenom.nom@devoteam.com', role: 'ADMIN' }
    });
    expect(component.loading()).toBe(false);
    expect(component.notice()).toBe('Connexion réussie.');
    http.verify();
  });
});
