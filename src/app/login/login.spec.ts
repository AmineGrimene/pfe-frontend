import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { vi } from 'vitest';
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

  it('confirms the session before navigating to the admin dashboard', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const component = TestBed.createComponent(Login).componentInstance;
    component.form.setValue({ email: 'prenom.nom@devoteam.com', password: 'test-password' });
    component.submit();
    expect(component.form.valid).toBe(true);
    expect(component.loading()).toBe(true);
    const http = TestBed.inject(HttpTestingController);
    const request = http.expectOne('/api/auth/login');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(component.form.getRawValue());
    const token = 'test.' + btoa(JSON.stringify({ exp: Date.now() / 1000 + 900 })) + '.test';
    request.flush({
      accessToken: token,
      tokenType: 'Bearer',
      expiresIn: 900,
      user: { id: 1, firstName: 'Prénom', lastName: 'Nom', email: 'prenom.nom@devoteam.com', role: 'ADMIN' }
    });
    expect(navigate).not.toHaveBeenCalled();
    const session = http.expectOne('/api/auth/me');
    expect(session.request.headers.get('Authorization')).toBe('Bearer ' + token);
    session.flush({ id: 1, role: 'ADMIN' });
    expect(component.loading()).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/admin', { replaceUrl: true });
    http.verify();
  });
});
