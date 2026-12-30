import { GraphQLError } from 'graphql';
import { CONTEXT, Inject, Injectable, Optional, Scope } from 'graphql-modules';
import { UUID_REGEX } from '../../../shared/constants.js';
import { isReadOnlyRole } from '../../../shared/helpers/read-only-role.js';
import { agentClientOfContext } from '../../agent/helpers/agent-feedback.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import {
  assertCanReadWorker,
  forbidden,
  type PayrollCaller,
} from '../helpers/payroll-access.helper.js';
import { PayrollWorkersProvider, type WorkerRow } from './workers.provider.js';

/**
 * Resolves who is calling payroll and which worker record is theirs. The checks in
 * `payroll-access.helper.ts` take what this returns; none of them relies on row-level security.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class PayrollAccessProvider {
  constructor(
    private authContextProvider: AuthContextProvider,
    private workersProvider: PayrollWorkersProvider,
    // Optional: absent when the provider is built directly (tests, scripts).
    @Optional() @Inject(CONTEXT) private requestContext?: GraphQLModules.GlobalContext,
  ) {}

  private callerPromise: Promise<PayrollCaller> | null = null;
  private callerWorkerPromise: Promise<WorkerRow | null> | null = null;

  public getCaller(): Promise<PayrollCaller> {
    this.callerPromise ??= this.resolveCaller();
    return this.callerPromise;
  }

  private async resolveCaller(): Promise<PayrollCaller> {
    const authContext = await this.authContextProvider.getAuthContext();
    const user = authContext?.user;
    const businessId = authContext?.tenant?.businessId;
    if (!user || !businessId) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }
    return {
      userId: user.userId && UUID_REGEX.test(user.userId) ? user.userId : null,
      roleId: user.roleId,
      businessId,
      isAgent: agentClientOfContext(this.requestContext) !== null,
      readOnly: !!authContext.readOnly || isReadOnlyRole(user.roleId),
    };
  }

  /**
   * The caller's own worker record in the business they act for, or null. Matches the worker by
   * the caller's user id and business explicitly; a worker invited but not linked yet is linked
   * here when the caller is the one who accepted its invitation (a caller who may only read gets
   * the worker all the same, and the link is left for later).
   */
  public getCallerWorker(): Promise<WorkerRow | null> {
    this.callerWorkerPromise ??= (async () => {
      const caller = await this.getCaller();
      if (!caller.userId) {
        return null;
      }
      const linked = await this.workersProvider.getWorkerByUserId(caller.businessId, caller.userId);
      if (linked) {
        return linked;
      }
      const invited = await this.workersProvider.getWorkerByAcceptedInvitation(
        caller.businessId,
        caller.userId,
      );
      if (!invited || caller.readOnly) {
        return invited;
      }
      await this.workersProvider.linkWorkerToUser(
        caller.businessId,
        invited.business_id,
        caller.userId,
      );
      return this.workersProvider.getWorkerByUserId(caller.businessId, caller.userId);
    })();
    return this.callerWorkerPromise;
  }

  public async requireCallerWorker(): Promise<WorkerRow> {
    const worker = await this.getCallerWorker();
    if (!worker) {
      throw forbidden('Your user is not linked to a worker record in this business');
    }
    return worker;
  }

  /** Throws unless the caller may read `worker`: a reviewer of its business, or the worker. */
  public async assertCanRead(worker: WorkerRow): Promise<void> {
    assertCanReadWorker(await this.getCaller(), worker);
  }

  /** The business payroll acts for: the caller's tenant. */
  public async getOwnerId(): Promise<string> {
    return (await this.getCaller()).businessId;
  }
}
