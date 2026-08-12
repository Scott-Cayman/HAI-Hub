import { ProductPage } from "@/components/app-shell";
import { EmployeeEditor } from "@/components/employee-editor";

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <ProductPage><EmployeeEditor id={id} /></ProductPage>; }

