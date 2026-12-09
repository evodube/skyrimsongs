// HearthhubAPI.h - put a mod's menu in Hearthhub's launcher (one key for all of them).
//
// Copy this one header into your plugin; nothing to link against. Include it after <Windows.h> (your PCH).
// Hearthhub is never required: if Hearthhub.dll isn't loaded, Get() returns null and your own key works as always.
//
//   case SKSE::MessagingInterface::kPostLoad:       // every plugin is loaded by now, whatever the load order
//       if (auto* hub = HearthhubAPI::Get()) {
//           HearthhubAPI::EntryV1 e{};
//           e.id = "MyMod.Menu";                      // never change it: Hearthhub keeps the player's choices by it
//           e.modName = "My Mod";                     // entries with the same mod name are grouped under it
//           e.label = "Menu";
//           e.description = "What it opens, one short line";
//           e.nativeKey = "F7";                       // your own key's name, shown in Hearthhub's settings
//           e.Open = [](void*) { MyMenu::Open(); return true; };
//           e.IsOpen = [](void*) { return MyMenu::IsOpen(); };
//           e.SetNativeKeyEnabled = [](void*, bool a_on) { g_ownKeyOn = a_on; };
//           hub->RegisterEntry(&e);
//       }
//
// While the player keeps an entry in the launcher (the default), Hearthhub calls SetNativeKeyEnabled(false) and the
// mod ignores its own key; taking it out of the launcher (Hearthhub's settings) calls SetNativeKeyEnabled(true).
// Nothing is written to the mod's own INI: the switch lives in memory only.
//
// Threads: Open, Close and IsOpen are called on the game's main thread (an SKSE task); SetNativeKeyEnabled can come
// from any thread (RegisterEntry's caller, or SKSE Menu Framework's page), so keep it to setting a flag.
//
// Hearthhub - one key for all of evodube's menus in Skyrim Special Edition. Copyright (C) 2026 evodube.
// This header may be used by any mod, under any licence (it's only an interface).
#pragma once

#include <cstdint>

namespace HearthhubAPI
{
	inline constexpr std::uint32_t kInterfaceVersion = 1;

	enum EntryFlags : std::uint32_t
	{
		Flag_None = 0,
		// A switch rather than a menu (show / hide a widget): picking it runs Open and the launcher just closes.
		Flag_Toggle = 1u << 0,
	};

	struct EntryV1
	{
		std::uint32_t size = sizeof(EntryV1);
		const char*   id = nullptr;           // unique and stable, e.g. "Hearthframe.Gallery" (required)
		const char*   modName = nullptr;      // e.g. "Hearthframe" (required)
		const char*   label = nullptr;        // e.g. "Gallery" (null: the mod's name)
		const char*   description = nullptr;  // one short line under it (optional)
		const char*   nativeKey = nullptr;    // the mod's own key, e.g. "F8" (optional)
		std::int32_t  order = 0;              // order among the mod's entries (lowest first)
		std::uint32_t flags = Flag_None;
		std::uint32_t accent = 0;             // 0xRRGGBB for the entry's medallion (0: Hearthhub's gold)
		void*         context = nullptr;      // handed back to every callback

		bool (*Open)(void* a_context) = nullptr;                          // required; false: it can't open right now
		void (*Close)(void* a_context) = nullptr;                         // optional
		bool (*IsOpen)(void* a_context) = nullptr;                        // optional
		void (*SetNativeKeyEnabled)(void* a_context, bool a_on) = nullptr;  // optional (see above)
	};

	struct InterfaceV1
	{
		std::uint32_t version;
		// Copies everything (the strings too). Registering the same id again replaces it. False: something required
		// is missing.
		bool (*RegisterEntry)(const EntryV1* a_entry);
		// True while the player keeps the entry in the launcher (and its own key is off).
		bool (*IsManaged)(const char* a_id);
		// The mod's own key changed (shown in Hearthhub's settings).
		void (*SetNativeKey)(const char* a_id, const char* a_keyName);
	};

	using GetInterfaceFn = const InterfaceV1* (*)(std::uint32_t a_version);

	// Hearthhub's interface, or null when Hearthhub isn't installed (or is too old for this header).
	inline const InterfaceV1* Get()
	{
		const HMODULE module = ::GetModuleHandleW(L"Hearthhub.dll");
		if (!module) {
			return nullptr;
		}
		const auto get = reinterpret_cast<GetInterfaceFn>(::GetProcAddress(module, "Hearthhub_GetInterface"));
		return get ? get(kInterfaceVersion) : nullptr;
	}
}
