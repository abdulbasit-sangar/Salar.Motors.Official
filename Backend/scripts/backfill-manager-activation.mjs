// One-time backfill for the manager account-status fix.
//
// Account status is now derived from emailVerified + isActive +
// activatedAt:
//   unverified -> pending -> active -> deactivated
// Accounts created before activatedAt existed have it as null, which
// would make a legacy ACTIVE manager look fine (isActive wins) but a
// legacy DEACTIVATED manager (inactive, but had logged in while
// active) look "pending". This script stamps activatedAt on those
// legacy rows so their status is correct:
//
//   - active managers (isActive true, activatedAt null)
//       activatedAt = lastLogin || createdAt || now
//   - deactivated managers (isActive false, emailVerified true,
//     lastLogin set, activatedAt null)
//       activatedAt = lastLogin
//
// Pending managers (verified, inactive, never logged in) are left
// untouched — activatedAt null is exactly what makes them pending.
//
// It also counts superadmins: the new single_superadmin unique index
// cannot build while more than one superadmin exists, so the script
// warns loudly in that case.
//
// Dry run by default (prints counts, writes nothing). Re-run with
// --apply to write. Run once, before or right after deploying the fix:
//   node scripts/backfill-manager-activation.mjs
//   node scripts/backfill-manager-activation.mjs --apply
import "dotenv/config";
import mongoose from "mongoose";

const applyChanges = process.argv.includes("--apply");

try {
  if (!process.env.MONGODB_URI) {
    throw new Error(
      "MONGODB_URI must be set in the environment or Backend/.env",
    );
  }

  await mongoose.connect(process.env.MONGODB_URI);
  const database = mongoose.connection.db;
  const admins = database.collection("admins");

  const superadminCount = await admins.countDocuments({ role: "superadmin" });
  console.log(`Superadmin accounts: ${superadminCount}`);
  if (superadminCount > 1) {
    console.warn(
      "WARNING: more than one superadmin exists. The single_superadmin " +
        "unique index will fail to build until the extra superadmin " +
        "account(s) are removed or demoted. Resolve this before deploying.",
    );
  }

  const activeFilter = {
    role: "manager",
    isActive: true,
    activatedAt: null,
  };
  const deactivatedFilter = {
    role: "manager",
    isActive: false,
    emailVerified: true,
    lastLogin: { $ne: null },
    activatedAt: null,
  };

  const [activeCount, deactivatedCount] = await Promise.all([
    admins.countDocuments(activeFilter),
    admins.countDocuments(deactivatedFilter),
  ]);

  console.log(`Active managers missing activatedAt: ${activeCount}`);
  console.log(`Deactivated managers missing activatedAt: ${deactivatedCount}`);

  if (!applyChanges) {
    console.log(
      "Dry run only. Rerun with --apply to stamp activatedAt on those accounts.",
    );
  } else {
    const now = new Date();

    const activeResult = await admins.updateMany(activeFilter, [
      {
        $set: {
          activatedAt: {
            $ifNull: ["$lastLogin", { $ifNull: ["$createdAt", now] }],
          },
        },
      },
    ]);

    const deactivatedResult = await admins.updateMany(deactivatedFilter, [
      { $set: { activatedAt: "$lastLogin" } },
    ]);

    console.log(`Stamped activatedAt on ${activeResult.modifiedCount} active managers.`);
    console.log(
      `Stamped activatedAt on ${deactivatedResult.modifiedCount} deactivated managers.`,
    );
  }
} catch (error) {
  console.error(`Backfill failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
