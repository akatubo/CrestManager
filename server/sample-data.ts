import { storage } from "./storage.js";
import type { InsertProperty } from "../shared/schema.js";

export async function seedSampleProperties(userId: string) {
  const sampleProperties: InsertProperty[] = [
    {
      name: "Uptown Residences",
      propertyType: "tenancy_house",
      address: "Plot 123, Guzape District, Abuja",
      status: "active",
      region: "FCT",
      location: { lat: 9.0765, lng: 7.3986 },
      ownerId: userId,
      managerId: null
    },
    {
      name: "Victoria Gardens",
      propertyType: "shortlet_apartment",
      address: "15 Adeola Odeku Street, Victoria Island, Lagos",
      status: "active", 
      region: "Lagos",
      location: { lat: 6.4241, lng: 3.4336 },
      ownerId: userId,
      managerId: null
    },
    {
      name: "Harmony Heights",
      propertyType: "tenancy_house",
      address: "12 Independence Avenue, Kaduna",
      status: "active",
      region: "Kaduna", 
      location: { lat: 10.5105, lng: 7.4165 },
      ownerId: userId,
      managerId: null
    },
    {
      name: "Royal Courts",
      propertyType: "hotel",
      address: "Plot 456, Asokoro District, Abuja",
      status: "under_maintenance",
      region: "FCT",
      location: { lat: 9.0579, lng: 7.5021 },
      ownerId: userId,
      managerId: null
    },
    {
      name: "Emerald Towers",
      propertyType: "shortlet_apartment",
      address: "24 Awolowo Road, Ikoyi, Lagos",
      status: "active",
      region: "Lagos",
      location: { lat: 6.4474, lng: 3.4553 },
      ownerId: userId,
      managerId: null
    }
  ];

  try {
    for (const property of sampleProperties) {
      await storage.createProperty(property);
    }
    console.log("Sample properties created successfully");
  } catch (error) {
    console.error("Error creating sample properties:", error);
  }
}