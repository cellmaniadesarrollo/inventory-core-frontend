import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { JwtPayload, LoginRequest, LoginResponse } from '../models/auth.model';
import { environment } from '../../../environments/environment';
import { ADMIN_GROUPS } from '../constants/groups';

// 👇 Deben ser IDÉNTICOS a los del TokenService del otro frontend
const TOKEN_KEY = 'access_token';
const REMEMBER_KEY = 'remember_me';
const COOKIE_DOMAIN = '.teamcellmania.com';
const REMEMBER_DAYS = 30;

@Injectable({ providedIn: 'root' })
export class AuthService {
    private readonly http = inject(HttpClient);
    private readonly router = inject(Router);

    private readonly _token = signal<string | null>(this.readToken());

    readonly token = this._token.asReadonly();
    readonly user = computed(() => this.decode(this._token()));

    constructor() {
        // Si el otro frontend hace login/logout, esta app se entera
        // al volver a la pestaña o cada cierto tiempo.
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) this.syncFromCookie();
        });
        window.addEventListener('focus', () => this.syncFromCookie());
        setInterval(() => this.syncFromCookie(), 5000);
    }

    login(data: LoginRequest) {
        return this.http
            .post<LoginResponse>(`${environment.apiUrl}/auth/login`, data)
            .pipe(
                tap(res => {
                    if (!res?.token) throw new Error('La respuesta no contiene token');
                    this.saveToken(res.token, !!data.remember);
                }),
            );
    }

    isLoggedIn(): boolean {
        const u = this.decode(this._token());
        if (!u) return false;
        return u.exp ? u.exp * 1000 > Date.now() : true;
    }

    logout() {
        this.deleteCookie(TOKEN_KEY);
        this.deleteCookie(REMEMBER_KEY);

        // Limpieza de restos del sistema anterior
        localStorage.removeItem('token');
        sessionStorage.removeItem('token');

        this._token.set(null);
        this.router.navigate(['/login']);
    }

    hasGroup(group: string): boolean {
        return this.user()?.groups?.includes(group) ?? false;
    }

    hasAnyGroup(groups: readonly string[]): boolean {
        return groups.some((g) => this.hasGroup(g));
    }

    readonly isAdmin = computed(() => this.hasAnyGroup(ADMIN_GROUPS));

    // "Recordarme" => cookie persistente; si no => cookie de sesión
    private saveToken(token: string, remember: boolean) {
        const days = remember ? REMEMBER_DAYS : undefined;
        this.setCookie(TOKEN_KEY, token, days);
        this.setCookie(REMEMBER_KEY, remember ? 'true' : 'false', days);
        this._token.set(token);
    }

    private readToken(): string | null {
        return this.getCookie(TOKEN_KEY);
    }

    /** Re-lee la cookie y actualiza el signal solo si cambió. */
    private syncFromCookie() {
        const current = this.getCookie(TOKEN_KEY);
        if (current === this._token()) return;

        this._token.set(current);

        // Si el otro frontend cerró sesión, mandamos al login
        if (!current && !this.router.url.startsWith('/login')) {
            this.router.navigate(['/login']);
        }
    }

    // ============================================
    // HELPERS DE COOKIES
    // ============================================

    private isLocalhost(): boolean {
        const host = window.location.hostname;
        return host === 'localhost' || host === '127.0.0.1';
    }

    private setCookie(name: string, value: string, days?: number) {
        let cookie = `${name}=${encodeURIComponent(value)}; Path=/; SameSite=Lax`;

        if (days) {
            const expires = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
            cookie += `; Expires=${expires.toUTCString()}`;
        }

        if (!this.isLocalhost()) {
            cookie += `; Domain=${COOKIE_DOMAIN}; Secure`;
        }

        document.cookie = cookie;
    }

    private getCookie(name: string): string | null {
        const match = document.cookie
            .split('; ')
            .find(row => row.startsWith(`${name}=`));
        return match ? decodeURIComponent(match.split('=').slice(1).join('=')) : null;
    }

    private deleteCookie(name: string) {
        let cookie = `${name}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;

        if (!this.isLocalhost()) {
            cookie += `; Domain=${COOKIE_DOMAIN}; Secure`;
        }

        document.cookie = cookie;
    }

    private decode(token: string | null): JwtPayload | null {
        if (!token) return null;
        try {
            const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
            const json = decodeURIComponent(
                atob(base64)
                    .split('')
                    .map(c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
                    .join(''),
            );
            return JSON.parse(json) as JwtPayload;
        } catch {
            return null;
        }
    }
}