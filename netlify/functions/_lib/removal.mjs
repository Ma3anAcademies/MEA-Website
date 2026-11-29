import { removeAllSubscriptions } from "./push.mjs";
/* Removing people's data, shared by admin (Parents & Children) and parents themselves
   (their own account, or one child). */
import { deleteParentAccount } from "./parents.mjs";
import { listAllChildren, removeChild } from "./children.mjs";
import { listEnrolments, deleteEnrolment } from "./enrolments.mjs";
import { deleteO2OForChild } from "./onetoone.mjs";
import { deleteThreadsForParent } from "./messages.mjs";
import { deleteUnpaidForParent } from "./invoices.mjs";

/** One child and everything tied to them: class places and one-to-one requests. */
export async function removeChildEverywhere(child, enrolments) {
  const all = enrolments || (await listEnrolments());
  await Promise.all(all.filter((e) => e.childId === child.id).map((e) => deleteEnrolment(e.id)));
  await deleteO2OForChild(child.id);
  await removeChild(child.parentId, child.id);
}
/** A whole family: the account, children, places, requests, messages and unpaid invoices
    (paid invoices are kept as financial records). */
export async function deleteFamily(parentId) {
  const [children, enrolments] = await Promise.all([listAllChildren(), listEnrolments()]);
  const theirs = children.filter((c) => c.parentId === parentId);
  const { error, account } = await deleteParentAccount(parentId);
  if (error) return { error };
  for (const c of theirs) await removeChildEverywhere(c, enrolments);
  await deleteThreadsForParent(parentId);
  await deleteUnpaidForParent(parentId);
  await removeAllSubscriptions(parentId);
  return { ok: true, children: theirs.length, account };
}
