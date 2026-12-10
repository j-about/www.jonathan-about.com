/**
 * The `Configuration sync` service account.
 *
 * Environment Sync and the seed go through the Directus REST API, which needs
 * an administrator token. The runtime never uses `ADMIN_PASSWORD`: it keeps a
 * dedicated user, suspended and without password or token, and only for the
 * duration of a startup gives it a fresh random token and the `active` status,
 * through its own database connection. At the end of the startup, the account
 * suspends itself through the Directus users API, then the database
 * connection makes sure it is suspended and without token. A suspended user is
 * not counted as a Studio seat by the Directus licence, and cannot sign in or
 * authenticate.
 *
 * The user's administrator access comes from the `Configuration sync` policy,
 * attached to the user (not to a role). The policy is part of the versioned
 * configuration; the user and its access row are not, and `d6s` leaves
 * user-attached access rows untouched, in pull and in mirror push alike.
 */

import { randomBytes } from 'node:crypto';
import { isDirectusError, updateUser, withOptions } from '@directus/sdk';
import type { AdminClient } from './configure.ts';
import type { DatabaseClient } from './database.ts';
import { errorFields, type LogFields, type Logger } from './log.ts';

export const SERVICE_ACCOUNT = {
	userId: 'e0d543a1-5398-407d-8755-a16957039123',
	accessId: '72fb9dad-4f8f-4c7b-a450-a62f6e6f9e58',
	policy: {
		id: '59ddd21e-dbd3-4cd7-b0dd-5e7a1f0ebf9f',
		name: 'Configuration sync',
		icon: 'sync',
		/** Shown in the Studio, in French like the other Studio texts of the versioned configuration. */
		description:
			'Accès administrateur du compte de service qui applique la configuration versionnée et le contenu initial au démarrage. Le compte est suspendu en dehors du démarrage.',
	},
} as const;

/** Creates the policy, the suspended user and their access row when missing, and repairs them when altered. */
export async function ensureServiceAccount(client: DatabaseClient): Promise<void> {
	const { policy, userId, accessId } = SERVICE_ACCOUNT;
	await client.query('BEGIN');
	try {
		await client.query(
			`INSERT INTO directus_policies (id, name, icon, description, ip_access, enforce_tfa, admin_access, app_access)
			VALUES ($1, $2, $3, $4, NULL, false, true, false)
			ON CONFLICT (id) DO UPDATE SET ip_access = NULL, enforce_tfa = false, admin_access = true, app_access = false`,
			[policy.id, policy.name, policy.icon, policy.description],
		);
		await client.query(
			`INSERT INTO directus_users (id, first_name, last_name, description, status, provider)
			VALUES ($1, 'Configuration', 'sync', $2, 'suspended', 'default')
			ON CONFLICT (id) DO UPDATE SET
				status = 'suspended', token = NULL, password = NULL, email = NULL, role = NULL,
				provider = 'default', external_identifier = NULL, tfa_secret = NULL`,
			[userId, 'Service account of the Directus container startup. Suspended outside startup.'],
		);
		await client.query(
			`INSERT INTO directus_access (id, role, "user", policy, sort)
			VALUES ($1, NULL, $2, $3, 1)
			ON CONFLICT (id) DO UPDATE SET role = NULL, "user" = EXCLUDED."user", policy = EXCLUDED.policy`,
			[accessId, userId, policy.id],
		);
		await client.query('COMMIT');
	} catch (error) {
		await client.query('ROLLBACK');
		throw error;
	}
}

/** Gives the service account a new random token and returns it. */
export async function activateServiceAccount(client: DatabaseClient): Promise<string> {
	const token = randomBytes(32).toString('hex');
	await client.query(`UPDATE directus_users SET status = 'active', token = $1 WHERE id = $2`, [
		token,
		SERVICE_ACCOUNT.userId,
	]);
	return token;
}

/** The statements of the database connection that suspending the account runs. */
export interface StatementRunner {
	query(text: string, values?: readonly unknown[]): Promise<unknown>;
}

/** Revokes the token and suspends the service account, in the database. */
export async function deactivateServiceAccount(client: StatementRunner): Promise<void> {
	await client.query(`UPDATE directus_users SET status = 'suspended', token = NULL WHERE id = $1`, [
		SERVICE_ACCOUNT.userId,
	]);
}

/** Longest wait for the users API to suspend the account before the database does it alone. */
export const API_SUSPENSION_TIMEOUT_MS = 30_000;

export interface SuspensionOptions {
	/** REST client authenticated with the account's own token. */
	readonly api: Pick<AdminClient, 'request'>;
	readonly database: StatementRunner;
	readonly logger: Logger;
}

/**
 * Suspends the service account and revokes its token: first through the
 * Directus users API, as the last request made with the token, then in the
 * database, whatever the outcome of the request.
 *
 * Directus keeps in memory the number of Studio seats it reports on its
 * licence page, and counts them again (dropping the number it kept) only
 * after a user update that sets an active status or a role. The update
 * therefore also sets the account's role, which stays none, so that the seat
 * of the account is released in that number at once. An update in the
 * database alone leaves the number counted while the account was active.
 */
export async function suspendServiceAccount(options: SuspensionOptions): Promise<void> {
	const { api, database, logger } = options;
	try {
		await api.request(
			withOptions(
				updateUser(
					SERVICE_ACCOUNT.userId,
					{ status: 'suspended', token: null, role: null },
					{ fields: ['id'] },
				),
				{ signal: AbortSignal.timeout(API_SUSPENSION_TIMEOUT_MS) },
			),
		);
	} catch (error) {
		logger.warn(
			'The service account could not suspend itself through the Directus API; Directus may count its seat until the next start',
			{ err: requestErrorFields(error) },
		);
	} finally {
		await deactivateServiceAccount(database);
	}
}

/** The status and error codes of a Directus error response, or the fields of any other error. */
function requestErrorFields(error: unknown): LogFields {
	if (isDirectusError(error)) {
		return {
			type: 'DirectusError',
			status: error.response.status,
			codes: error.errors.map((entry) => entry.extensions.code),
		};
	}
	return errorFields(error);
}
