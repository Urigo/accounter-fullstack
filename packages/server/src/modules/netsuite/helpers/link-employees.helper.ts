import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { createEmployeeBusiness } from '../../employee-expenses/helpers/employee-business.helper.js';
import { ExpenseEmployeesProvider } from '../../employee-expenses/providers/expense-employees.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { NetSuiteLinksProvider } from '../providers/netsuite-links.provider.js';
import type { NetSuiteContext } from './netsuite-context.helper.js';
import type { NetSuiteEmployee } from './netsuite.helper.js';

type Person = { id: string; name: string; email?: string | null };

const normalize = (value: string) => value.trim().replaceAll(/\s+/g, ' ').toLowerCase();

/** The only one of the people it fits; null when there is none, or more than one */
function onlyMatch(people: readonly Person[], fits: (person: Person) => boolean): string | null {
  const ids = new Set(people.filter(fits).map(person => person.id));
  return ids.size === 1 ? [...ids][0]! : null;
}

/**
 * The person in Accounter a NetSuite employee is, by email address and then by name. Only a match
 * that is certain counts: NetSuite accounts exist where many employees share one address.
 */
export function matchEmployee(
  employee: Pick<NetSuiteEmployee, 'id' | 'name' | 'firstName' | 'lastName' | 'email'>,
  allEmployees: ReadonlyArray<Pick<NetSuiteEmployee, 'id' | 'email'>>,
  people: readonly Person[],
): string | null {
  const email = employee.email && normalize(employee.email);
  const isShared = allEmployees.some(
    other => other.id !== employee.id && !!other.email && normalize(other.email) === email,
  );
  if (email && !isShared) {
    const byEmail = onlyMatch(
      people,
      person => !!person.email && normalize(person.email) === email,
    );
    if (byEmail) {
      return byEmail;
    }
  }
  const names = new Set(
    [employee.name, [employee.firstName, employee.lastName].filter(Boolean).join(' ')]
      .filter(Boolean)
      .map(normalize),
  );
  return onlyMatch(people, person => names.has(normalize(person.name)));
}

/**
 * Makes sure each of the given NetSuite employees is a person in Accounter: one linked before, one
 * that matches, or a new one. Returns the business of each by NetSuite id, and how many were
 * created. All of them or none, in one transaction.
 */
export async function linkEmployees(
  injector: Injector,
  context: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
  wantedIds: ReadonlySet<string>,
  allEmployees: readonly NetSuiteEmployee[],
): Promise<{ businessIds: Map<string, string>; created: number }> {
  const { ownerId, accountId: netsuiteAccountId } = context;
  const links = injector.get(NetSuiteLinksProvider);
  const people = injector.get(ExpenseEmployeesProvider);
  const [listed, businesses, { locality }] = await Promise.all([
    people.getEmployees(ownerId),
    injector.get(BusinessesProvider).getAllBusinesses(),
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
  ]);
  const others: Person[] = businesses.filter(business => business.owner_id === ownerId);

  return injector.get(TenantAwareDBClient).transaction(async client => {
    await links.lockAccount(ownerId, client);
    const businessIds = new Map(
      (await links.getLinks(ownerId, netsuiteAccountId, ['employee'], client)).map(link => [
        link.netsuite_id,
        link.business_id!,
      ]),
    );
    const taken = new Set(businessIds.values());
    const added: NetSuiteEmployee[] = [];
    let created = 0;
    for (const employee of allEmployees) {
      if (!wantedIds.has(employee.id) || businessIds.has(employee.id)) {
        continue;
      }
      const free = (person: Person) => !taken.has(person.id);
      let businessId =
        matchEmployee(employee, allEmployees, listed.filter(free)) ??
        // someone the books already know, although nobody listed them as an employee
        matchEmployee({ ...employee, email: null }, allEmployees, others.filter(free));
      if (!businessId) {
        businessId = await createEmployeeBusiness(
          injector,
          {
            ownerId,
            name: employee.name,
            email: employee.email,
            country: locality,
          },
          client,
        );
        created += 1;
      }
      await links.setLink(
        {
          ownerId,
          netsuiteAccountId,
          recordType: 'employee',
          netsuiteId: employee.id,
          businessId,
        },
        client,
      );
      businessIds.set(employee.id, businessId);
      taken.add(businessId);
      added.push(employee);
    }

    // NetSuite knows who approves whose expenses; a manager somebody chose here stays
    const managers = new Map(listed.map(person => [person.id, person.manager_id]));
    for (const { id, supervisorId } of added) {
      const employeeId = businessIds.get(id)!;
      const managerId = supervisorId ? businessIds.get(supervisorId) : undefined;
      if (managerId && managerId !== employeeId && !managers.get(employeeId)) {
        await people.setManager({ ownerId, employeeId, managerId }, client);
      }
    }
    return { businessIds, created };
  });
}
