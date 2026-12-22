import { SupplierCreate } from "./SupplierCreate";
import { SupplierEdit } from "./SupplierEdit";
import { SupplierList } from "./SupplierList";
import { SupplierShow } from "./SupplierShow";

export default {
  list: SupplierList,
  create: SupplierCreate,
  edit: SupplierEdit,
  show: SupplierShow,
  recordRepresentation: "name",
};
