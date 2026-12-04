import { sqlDb } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateCloudUser(
  uid: string,
  email: string,
  displayName = ''
) {
  try {
    const result = await sqlDb
      .insert(users)
      .values({
        uid,
        email,
        displayName,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Failed to upsert Cloud SQL user:', error);
    throw new Error('Não foi possível sincronizar o perfil da conta. Tente novamente.', {
      cause: error,
    });
  }
}
