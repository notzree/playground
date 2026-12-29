import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, TYPE } from '../../src/theme/tokens';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: COLORS.bg,
          borderTopColor: COLORS.border,
          borderTopWidth: 1,
          height: 64,
          paddingBottom: 8,
          paddingTop: 8
        },
        tabBarActiveTintColor: COLORS.ink,
        tabBarInactiveTintColor: COLORS.inkMuted,
        tabBarLabelStyle: {
          ...TYPE.micro,
          fontSize: 9,
          marginTop: 2
        }
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'DROP',
          tabBarIcon: ({ focused }) => (
            <Ionicons
              name={focused ? 'layers' : 'layers-outline'}
              size={18}
              color={focused ? COLORS.ink : COLORS.inkMuted}
            />
          )
        }}
      />
      <Tabs.Screen
        name="fits"
        options={{
          title: 'MY FITS',
          tabBarIcon: ({ focused }) => (
            <Ionicons
              name={focused ? 'grid' : 'grid-outline'}
              size={18}
              color={focused ? COLORS.ink : COLORS.inkMuted}
            />
          )
        }}
      />
      <Tabs.Screen
        name="photos"
        options={{
          title: 'PHOTOS',
          tabBarIcon: ({ focused }) => (
            <Ionicons
              name={focused ? 'person' : 'person-outline'}
              size={18}
              color={focused ? COLORS.ink : COLORS.inkMuted}
            />
          )
        }}
      />
    </Tabs>
  );
}
