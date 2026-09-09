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
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>("");

  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
  });

  const { data: units = [] } = useQuery<Unit[]>({
    queryKey: ["/api/properties", selectedPropertyId, "units"],
    enabled: !!selectedPropertyId,
  });

  const availableUnits = units.filter(unit => unit.status === "vacant");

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