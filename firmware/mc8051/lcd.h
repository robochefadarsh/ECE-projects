#ifndef CHIMERA_X_LCD_H
#define CHIMERA_X_LCD_H

#include "security.h"

/*
 * 16x2 Character LCD Interface (Placeholder)
 * Hardware: HD44780-compatible 16x2 LCD + 10k ohm contrast potentiometer.
 *
 * TODO [VERIFY]: Confirm 4-bit vs 8-bit wiring and RS / RW / EN / D0-D7
 * pins on the 8051 I2C PRO-2 trainer board before implementing driver code.
 */

void lcd_init_placeholder(void);
void lcd_update_placeholder(unsigned int distance_cm, unsigned char valid, SecurityState state);

#endif
