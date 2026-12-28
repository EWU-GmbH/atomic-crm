// FIXME: This should be exported from the ra-core package
type CanAccessParams<
  RecordType extends Record<string, any> = Record<string, any>,
> = {
  action: string;
  resource: string;
  record?: RecordType;
};

export const canAccess = <
  RecordType extends Record<string, any> = Record<string, any>,
>(
  role: string,
  params: CanAccessParams<RecordType>,
) => {
  if (role === "admin") {
    return true;
  }

  // Non admins can't access the sales resource
  if (params.resource === "sales") {
    return false;
  }

  // Non admins can't access the configuration resource
  if (params.resource === "configuration") {
    return false;
  }

  // Phase 1: central suppliers & bulk JSON import are admin-only
  if (
    params.resource === "suppliers" ||
    params.resource === "import" ||
    params.resource === "mailboxes" ||
    params.resource === "email_messages"
  ) {
    return false;
  }

  // Consultants can be listed/read by active freelancers for deal dropdowns,
  // but creating/editing/deleting consultants is admin-only.
  if (params.resource === "cds_consultants") {
    return params.action === "list" || params.action === "show";
  }

  // Freelancer export protection: disable bulk CSV/JSON exports for non-admins
  if (params.action === "export") {
    return false;
  }

  return true;
};
