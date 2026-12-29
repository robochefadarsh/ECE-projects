#include "lcd.h"

void lcd_init_placeholder(void) {
    /* Initialize HD44780 sequence once RS/EN/Data port pins are verified. */
}

void lcd_update_placeholder(unsigned int distance_cm, unsigned char valid, SecurityState state) {
    /*
     * Line 1: "CHIMERA X [SAFE]" / "[WARN]" / "[DNGR]" / "[ERR ]"
     * Line 2: "DIST: 085 cm    " or "ECHO TIMEOUT    "
     */
    (void)distance_cm;
    (void)valid;
    (void)state;
}
