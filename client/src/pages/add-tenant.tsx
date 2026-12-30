import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { z } from "zod";
import type { Property, Unit } from "@shared/schema";
import { buildSchedule, frequencyLabel, type RentFrequency } from "@shared/rent";
import { naira, selectClass, showDate } from "@/components/finance/shared";

const formSchema = z.object({
  name: z.string().min(1, "Name is required"),
  email: z.string().email("Valid email is required"),
  phone: z.string().optional(),
  role: z.literal("tenant"),
  unitId: z.string().optional(),
  leaseStart: z.string().optional(),
  leaseEnd: z.string().optional(),
}).refine((data) => !data.unitId || Boolean(data.leaseStart), {
  message: "Lease start date is required when assigning a unit",
  path: ["leaseStart"],
}).refine((data) => !data.leaseStart || !data.leaseEnd || data.leaseEnd >= data.leaseStart, {
  message: "Lease end date must be on or after the start date",
  path: ["leaseEnd"],
});

type FormData = z.infer<typeof formSchema>;

export default function AddTenant() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [frequency, setFrequency] = useState<RentFrequency>("annual");
  const [rent, setRent] = useState("");
  const [custom, setCustom] = useState([{ dueDate: "", amount: "" }]);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>("");

  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
  });

  const { data: units = [] } = useQuery<Unit[]>({
    queryKey: ["/api/properties", selectedPropertyId, "units"],
    enabled: !!selectedPropertyId,
  });

  const availableUnits = units.filter(unit => unit.status === "vacant" && unit.rentalType === "tenancy");

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      role: "tenant",
      unitId: "",
      leaseStart: "",
      leaseEnd: "",
    },
  });

  const createTenantMutation = useMutation({
    mutationFn: async (data: FormData) => {
      const response = await apiRequest("POST", "/api/tenants", {
        name: data.name,
        email: data.email,
        phone: data.phone || undefined,
        unitId: data.unitId || undefined,
        leaseStart: data.leaseStart || undefined,
        leaseEnd: data.leaseEnd || undefined,
        ...(data.unitId ? {
          rentFrequency: frequency,
          // For custom instalments the server adds up the total itself.
          rentAmount: frequency === "custom" ? custom[0].amount : rent,
          instalments: frequency === "custom" ? custom : undefined,
        } : {}),
      });
      return response.json() as Promise<{
        user: { id: string; name: string; email: string };
        temporaryPassword: string;
        inviteEmailSent: boolean;
      }>;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/tenants"] });
      queryClient.invalidateQueries({ queryKey: ["/api/properties"] });
      toast({
        title: "Tenant created",
        description: result.inviteEmailSent
          ? "An invitation email was sent to the new tenant account."
          : `Share this one-time temporary password securely: ${result.temporaryPassword}`,
      });
      setLocation("/tenants");
    },
    onError: (error: any) => {
      toast({
        title: "Error", 
        description: error.message || "Failed to create tenant.",
        variant: "destructive",
      });
    },
  });

  const [leaseStart, leaseEnd] = [form.watch("leaseStart"), form.watch("leaseEnd")];
  let preview: ReturnType<typeof buildSchedule> = [];
  let previewProblem = "";
  if (form.watch("unitId") && leaseStart && leaseEnd && (frequency === "custom" ? custom.every((row) => row.dueDate && row.amount) : rent)) {
    try {
      preview = buildSchedule({ frequency, start: leaseStart, end: leaseEnd, amount: rent, custom });
    } catch (error) {
      previewProblem = (error as Error).message;
    }
  }

  const onSubmit = (data: FormData) => {
    createTenantMutation.mutate(data);
  };

  return (
    <div className="app-container">
      <Header 
        title="Add Tenant" 
        showBack={true}
        bgColor={user?.role === "landlord" ? "bg-landlord" : "bg-manager"}
      />
      
      <div className="p-4 pb-nav">
        <Card>
          <CardHeader>
            <CardTitle>Tenant Information</CardTitle>
          </CardHeader>
          <CardContent>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                {/* Full Name */}
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Full Name *</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="Enter tenant's full name"
                          data-testid="input-tenant-name"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Email */}
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email Address *</FormLabel>
                      <FormControl>
                        <Input 
                          type="email"
                          placeholder="tenant@email.com"
                          data-testid="input-tenant-email"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Phone */}
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Phone Number</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="+234 803 123 4567"
                          data-testid="input-tenant-phone"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Property Selection */}
                <FormField
                  control={form.control}
                  name="unitId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Property</FormLabel>
                      <Select
                        value={selectedPropertyId}
                        onValueChange={(propertyId) => {
                          setSelectedPropertyId(propertyId);
                          field.onChange(""); // Reset unit selection when property changes
                        }}
                      >
                        <FormControl>
                          <SelectTrigger data-testid="select-property">
                            <SelectValue placeholder="Select a property (optional)" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {properties.map((property) => (
                            <SelectItem key={property.id} value={property.id}>
                              {property.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Unit Selection */}
                {selectedPropertyId && (
                  <FormField
                    control={form.control}
                    name="unitId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Available Unit</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger data-testid="select-unit">
                              <SelectValue placeholder="Select an available unit" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {availableUnits.map((unit) => (
                              <SelectItem key={unit.id} value={unit.id}>
                                Unit {unit.unitNumber} - ₦{parseFloat(unit.rentAmount).toLocaleString()}/month
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                {/* Lease Start Date */}
                {form.watch("unitId") && (
                  <FormField
                    control={form.control}
                    name="leaseStart"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Lease Start Date *</FormLabel>
                        <FormControl>
                          <Input 
                            type="date"
                            data-testid="input-lease-start"
                            {...field} 
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                {/* Lease End Date */}
                {form.watch("unitId") && (
                  <FormField
                    control={form.control}
                    name="leaseEnd"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Lease End Date</FormLabel>
                        <FormControl>
                          <Input 
                            type="date"
                            data-testid="input-lease-end"
                            {...field} 
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                {/* Rent */}
                {form.watch("unitId") && (
                  <div className="space-y-4 rounded-lg border p-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="rent-frequency" className="text-sm font-medium">Rent is paid *</label>
                        <select id="rent-frequency" className={selectClass} value={frequency} onChange={(event) => setFrequency(event.target.value as RentFrequency)}>
                          <option value="annual">Yearly</option>
                          <option value="biannual">Every 6 months</option>
                          <option value="quarterly">Every 3 months</option>
                          <option value="monthly">Monthly</option>
                          <option value="custom">Custom instalments</option>
                        </select>
                      </div>
                      {frequency !== "custom" && (
                        <div>
                          <label htmlFor="rent-amount" className="text-sm font-medium">Rent per {frequencyLabel[frequency]} (₦) *</label>
                          <Input id="rent-amount" type="number" min="0.01" step="0.01" required value={rent} onChange={(event) => setRent(event.target.value)} />
                        </div>
                      )}
                    </div>
                    {frequency === "custom" && (
                      <div className="space-y-2">
                        {custom.map((row, index) => (
                          <div key={index} className="flex gap-2">
                            <Input aria-label={`Instalment ${index + 1} due date`} type="date" required value={row.dueDate} onChange={(event) => setCustom(custom.map((item, i) => (i === index ? { ...item, dueDate: event.target.value } : item)))} />
                            <Input aria-label={`Instalment ${index + 1} amount`} type="number" min="0.01" step="0.01" placeholder="Amount (₦)" required value={row.amount} onChange={(event) => setCustom(custom.map((item, i) => (i === index ? { ...item, amount: event.target.value } : item)))} />
                            {custom.length > 1 && <Button type="button" variant="outline" onClick={() => setCustom(custom.filter((_, i) => i !== index))}>Remove</Button>}
                          </div>
                        ))}
                        <Button type="button" variant="outline" size="sm" onClick={() => setCustom([...custom, { dueDate: "", amount: "" }])}>Add instalment</Button>
                      </div>
                    )}
                    {frequency !== "monthly" && !leaseEnd && <p className="text-sm text-amber-800">Add a lease end date to set up this rent schedule.</p>}
                    {previewProblem && <p role="alert" className="text-sm text-red-800">{previewProblem}</p>}
                    {preview.length > 0 && (
                      <div className="text-sm">
                        <p className="font-medium">Rent due</p>
                        <ul className="mt-1 text-slate-600">{preview.slice(0, 6).map((row) => <li key={row.dueDate}>{showDate(row.dueDate)}: {naira(row.amount)}</li>)}</ul>
                        {preview.length > 6 && <p className="text-slate-600">and {preview.length - 6} more</p>}
                      </div>
                    )}
                  </div>
                )}

                {/* Info Notice */}
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                  <p className="text-sm text-blue-800">
                    <strong>Note:</strong> A unique temporary password will be generated after creation.
                    Share it with the tenant through a secure channel.
                  </p>
                </div>

                {/* Submit Button */}
                <Button
                  type="submit"
                  className="w-full bg-manager text-white"
                  disabled={createTenantMutation.isPending}
                  data-testid="button-create-tenant"
                >
                  {createTenantMutation.isPending ? "Creating..." : "Create Tenant"}
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>
      </div>

      <BottomNavigation role={user?.role || "property_manager"} active="tenants" />
    </div>
  );
}