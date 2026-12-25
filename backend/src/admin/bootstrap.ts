import type { Pool } from 'pg';
import { transaction } from '../platform/db';
import { operatorEmail } from './auth';

export async function bootstrapAdmin(db: Pool, companyDomain: string, address: string) {
  const email = operatorEmail(address.trim());
  if (!email?.endsWith('@' + companyDomain)) throw Error('Expected a company Google email.');

  await transaction(db, async tx => {
    // Serialize competing first-Admin attempts, including ones for different accounts.
    await tx.query('LOCK TABLE admin_users IN SHARE ROW EXCLUSIVE MODE');
    if ((await tx.query("SELECT 1 FROM admin_users WHERE role='admin' LIMIT 1")).rowCount)
      throw Error('An Admin already exists. Use the dashboard to manage roles.');
    const user = await tx.query(
      `SELECT role FROM admin_users WHERE username=$1 AND email=$1
       AND NOT disabled AND google_sub IS NOT NULL AND sign_ins > 0`,
      [email]
    );
    if (!user.rowCount) throw Error('Expected an active company account that has signed in with Google.');
    await tx.query("UPDATE admin_users SET role='admin',access_revision=access_revision+1 WHERE username=$1", [email]);
    await tx.query(
      `INSERT INTO admin_access_log(actor,target,action,previous_role,new_role)
       VALUES ('db:' || current_user,$1,'bootstrap',$2,'admin')`,
      [email, user.rows[0].role]
    );
  });
}
