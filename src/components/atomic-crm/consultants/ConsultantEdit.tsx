import { Form } from "ra-core";
import { Edit } from "@/components/admin/edit";
import { SaveButton } from "@/components/admin/form";
import { CancelButton } from "@/components/admin/cancel-button";
import { DeleteButton } from "@/components/admin/delete-button";
import { Card, CardContent } from "@/components/ui/card";
import { ConsultantInputs } from "./ConsultantInputs";
import { validateConsultantScopes } from "./consultantUtils";

export const ConsultantEdit = () => (
  <Edit redirect="show" title="Berater bearbeiten">
    <Card className="max-w-3xl">
      <CardContent className="pt-6">
        <Form validate={validateConsultantScopes}>
          <ConsultantInputs />
          <div className="flex justify-between items-center gap-2 mt-6">
            <DeleteButton redirect="list" />
            <div className="flex gap-2">
              <CancelButton />
              <SaveButton />
            </div>
          </div>
        </Form>
      </CardContent>
    </Card>
  </Edit>
);
