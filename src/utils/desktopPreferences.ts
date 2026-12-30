/**
 * What the app takes from the old desktop app when the user asks for it (#122), by its name in Local Storage.
 * Not here: the keys (they go to the server), sign-ins of cloud storage, chats, histories and what the app works out again.
 */
export const DESKTOP_PREFERENCES = [
  'ui_theme_v1', 'ui_shortcuts_v1', 'ui_mode_v1', 'studio_sidebar_collapsed_v1', 'studio_onboarding_completed_v1', 'startup_preferences_v1', 'autosave_settings_v1', 'avpe.splash.settings.v1',
  'recent_projects_v1', 'user_profiles_v1', 'active_profile_id_v1',
  'custom_style_presets', 'custom_shot_type_presets', 'custom_lighting_presets', 'comfyui_presets_v1', 'comfyui_favorites_v1', 'imported_asset_packs_v1',
  'model_toggles_v1', 'preferred_image_model_v1', 'outfit_image_model_v1', 'angle_image_model_v1', 'character_sheet_model_v1', 'character_sheet_model_v2', 'creature_clay_model_v1', 'creature_clay_model_v2', 'burst_storyboard_model_v1',
  'video_provider_preference_v1', 'bytedance_provider_preference_v1', 'google_model_provider_v1', 'magi2_provider',
  'project_hub_ui_prefs_v1', 'image_workspace_ui_prefs_v1', 'video_workspace_ui_prefs_v1', 'project_world_section_v1', 'avpe.upscalePro.settings', 'avpe.film.v1',
  'comfyui_config_v1', 'local_llm_config_v1', 'local_models_settings_v1', 'draw_things_url_v1', 'local_asset_library_root_v1',
  'assistant_agent_choice_v1', 'assistant_behavior_memory_v1', 'assistant_coach_enabled_v1',
] as const;
