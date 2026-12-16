import { expect, test } from '@playwright/test';
import {
  SCHOOL_A,
  SCHOOL_B,
  SCHOOL_C_SUSPENDED_CONST,
  SCHOOL_DEMO_CONST,
  USER_FIXTURES,
  getUser,
} from '../fixtures/schools';

test.describe('E2E synthetic fixtures', () => {
  test('SCHOOL_A has the expected properties', () => {
    expect(SCHOOL_A).toMatchObject({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      slug: 'etablissement-alpha',
      status: 'active',
      is_demo: false,
    });
  });

  test('SCHOOL_B has the expected properties', () => {
    expect(SCHOOL_B).toMatchObject({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      slug: 'institut-beta',
      status: 'active',
      is_demo: false,
    });
  });

  test('the suspended school is not active', () => {
    expect(SCHOOL_C_SUSPENDED_CONST.status).toBe('suspended');
    expect(SCHOOL_C_SUSPENDED_CONST.is_demo).toBe(false);
  });

  test('the demo school is active and marked as demo', () => {
    expect(SCHOOL_DEMO_CONST.is_demo).toBe(true);
    expect(SCHOOL_DEMO_CONST.status).toBe('active');
  });

  test('active schools have one synthetic user for each school role', () => {
    expect(USER_FIXTURES).toHaveLength(17);

    const alphas = USER_FIXTURES.filter((user) => user.school_slug === 'etablissement-alpha');
    const betas = USER_FIXTURES.filter((user) => user.school_slug === 'institut-beta');
    const demoUsers = USER_FIXTURES.filter((user) => user.school_slug === 'ecole-demo');
    const roles = ['director', 'admin', 'registrar', 'accountant', 'teacher'];

    expect(alphas).toHaveLength(5);
    expect(betas).toHaveLength(5);
    expect(demoUsers).toHaveLength(5);

    for (const role of roles) {
      expect(alphas.some((user) => user.role === role)).toBe(true);
      expect(betas.some((user) => user.role === role)).toBe(true);
      expect(demoUsers.some((user) => user.role === role)).toBe(true);
    }
  });

  test('the platform dev user has no school membership', () => {
    const devUser = USER_FIXTURES.find((user) => user.role === 'dev');

    expect(devUser).toBeDefined();
    expect(devUser?.school_id).toBeNull();
    expect(devUser?.school_slug).toBeNull();
  });

  test('the suspended administrator is inactive', () => {
    const suspendedAdmin = USER_FIXTURES.find((user) => !user.is_active && user.role === 'admin');

    expect(suspendedAdmin).toBeDefined();
    expect(suspendedAdmin?.school_slug).toBe('etablissement-gamma');
  });

  test('getUser returns the requested school role', () => {
    const director = getUser('director', 'etablissement-alpha');

    expect(director.role).toBe('director');
    expect(director.school_slug).toBe('etablissement-alpha');
    expect(director.email).toBe('directeur.etablissement-alpha@univia.test');
  });

  test('getUser rejects an unknown role', () => {
    expect(() => getUser('invalid' as never, 'etablissement-alpha')).toThrow();
  });
});
