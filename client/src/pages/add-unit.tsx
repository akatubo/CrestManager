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
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { insertUnitSchema } from "@shared/schema";
import { z } from "zod";
import type { Property } from "@shared/schema";

const formSchema = insertUnitSchema;

type FormData = z.infer<typeof formSchema>;

export default function AddUnit() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
  });

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      propertyId: "",
      unitNumber: "",
      floor: "",
      type: "apartment",
      status: "vacant",
      rentAmount: "",
      rentalType: "tenancy",
    },
  });

  const rentalType = form.watch("rentalType");

  const createUnitMutation = useMutation({
    mutationFn: async (data: FormData) => {
      return apiRequest("POST", `/api/properties/${data.propertyId}/units`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/properties"] });
      toast({
        title: "Success",
        description: "Unit has been created successfully.",
      });
      setLocation("/properties");
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create unit.",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: FormData) => {
    createUnitMutation.mutate(data);
  };

  return (
    <div className="app-container">
      <Header 
        title="Add Unit" 
        showBack={true}
        bgColor={user?.role === "landlord" ? "bg-landlord" : "bg-manager"}
      />
      
      <div className="p-4 pb-nav">
        <Card>
          <CardHeader>
            <CardTitle>Unit Details</CardTitle>
          </CardHeader>
          <CardContent>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                {/* Property Selection */}
                <FormField
                  control={form.control}
                  name="propertyId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Property *</FormLabel>
                      <Select onValueChange={(value) => {
                        field.onChange(value);
                        const type = properties.find((property) => property.id === value)?.propertyType;
                        form.setValue("rentalType", type === "hotel" ? "hotel" : type === "shortlet_apartment" ? "shortlet" : "tenancy");
                      }} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-property">
                            <SelectValue placeholder="Select a property" />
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

                {/* Rental Type */}
                <FormField
                  control={form.control}
                  name="rentalType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>How is this unit let? *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-rental-type"><SelectValue /></SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="tenancy">Annual / long-term tenant</SelectItem>
                          <SelectItem value="shortlet">Shortlet</SelectItem>
                          <SelectItem value="hotel">Hotel</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Unit Number */}
                <FormField
                  control={form.control}
                  name="unitNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Unit Number *</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="e.g., A101, B205"
                          data-testid="input-unit-number"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Floor */}
                <FormField
                  control={form.control}
                  name="floor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Floor</FormLabel>
                      <FormControl>
                        <Input 
                          placeholder="e.g., Ground Floor, 1st Floor"
                          data-testid="input-floor"
                          {...field} 
                          value={field.value ?? ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Unit Type */}
                <FormField
                  control={form.control}
                  name="type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Unit Type *</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-unit-type">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="apartment">Apartment</SelectItem>
                          <SelectItem value="room">Room</SelectItem>
                          <SelectItem value="house">House</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
                  New units start vacant. Occupancy is updated automatically when an active lease is created.
                </p>

                {/* Rent Amount */}
                <FormField
                  control={form.control}
                  name="rentAmount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{rentalType === "tenancy" ? "Usual monthly rent (₦) *" : "Usual nightly rate (₦) *"}</FormLabel>
                      <FormControl>
                        <Input 
                          type="number"
                          placeholder="e.g., 450000"
                          data-testid="input-rent-amount"
                          {...field} 
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Submit Button */}
                <Button
                  type="submit"
                  className="w-full bg-manager text-white"
                  disabled={createUnitMutation.isPending}
                  data-testid="button-create-unit"
                >
                  {createUnitMutation.isPending ? "Creating..." : "Create Unit"}
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>
      </div>

      <BottomNavigation role={user?.role || "property_manager"} active="properties" />
    </div>
  );
}