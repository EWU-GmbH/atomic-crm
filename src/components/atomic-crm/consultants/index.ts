import { formatConsultantLabel } from "../ewu/ewuOptions";
import type { CdsConsultant } from "../types";
import { ConsultantCreate } from "./ConsultantCreate";
import { ConsultantEdit } from "./ConsultantEdit";
import { ConsultantList } from "./ConsultantList";
import { ConsultantShow } from "./ConsultantShow";

export default {
  list: ConsultantList,
  create: ConsultantCreate,
  edit: ConsultantEdit,
  show: ConsultantShow,
  recordRepresentation: (record: CdsConsultant) =>
    formatConsultantLabel(record),
};
